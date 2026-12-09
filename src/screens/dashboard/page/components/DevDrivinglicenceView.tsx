
import React, { useState, useEffect, useRef } from "react";

import {
  View,
  Text,
  Image,
  StyleSheet,
  Platform,
  ActivityIndicator,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Alert,
  useWindowDimensions,
  NativeModules,
  Animated,
  PanResponder,
} from "react-native";

import { launchImageLibrary } from "react-native-image-picker";
import TextRecognition from "@react-native-ml-kit/text-recognition";

import {
  check,
  request,
  PERMISSIONS,
  RESULTS,
  openSettings,
} from "react-native-permissions";

import MaterialIcons from "@react-native-vector-icons/material-icons";
import useTranslations from "../../../../hooks/useTranslations";
import { ERP_COLOR_CODE } from "../../../../utils/constants";
import RNFS from "react-native-fs";
import ImageResizer from "@bam.tech/react-native-image-resizer";
import { useNavigation } from "@react-navigation/native";
import { downloadAndShare } from "../../../../utils/helpers";
import DynamicJsonView from "./DynamicJsonView";
import { useAppSelector } from "../../../../store/hooks";
import DeviceInfo from "react-native-device-info";
import ExistingFilePreview from "./ExistingFilePreview";

const { DocumentScanner } = NativeModules;

const REDUCTO_URL = "https://platform.reducto.ai";

// IMPORTANT:
// Replace this with your backend proxy implementation.
// Never put a production Reducto API key inside a mobile app.
const REDUCTO_API_KEY = "2c702e638c21fb71f6a05378d82114f8e433903caf91babc8856edc0fe1c4a439799522923cb9f78eaa1afff9447450f";
// --------------------------------------------------
// SCANNER
// --------------------------------------------------

const launchScannerAsync = (options: any) => {
  return new Promise<any>((resolve, reject) => {
    if (!DocumentScanner) {
      reject(new Error("DocumentScanner module not linked"));
      return;
    }

    try {
      DocumentScanner.launchScanner(options, (result: any) => {
        resolve(result);
      });
    } catch (error) {
      reject(error);
    }
  });
};

// --------------------------------------------------
// OCR TYPES
// --------------------------------------------------

type OcrField = {
  key: string;
  normalizedKey: string;
  path: string;
  value: string;
};

// --------------------------------------------------
// UNIVERSAL OCR HELPERS
// --------------------------------------------------

const normalizeKey = (key: string): string => {
  return String(key || "")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
};

const cleanOcrText = (value: any): string => {
  if (value === null || value === undefined) return "";

  if (typeof value === "string" || typeof value === "number") {
    return String(value)
      .replace(/\s+/g, " ")
      .trim();
  }

  return "";
};

const isMetadataKey = (key: string): boolean => {
  const normalized = normalizeKey(key);

  return [
    "confidence",
    "citations",
    "citation",
    "bbox",
    "boundingbox",
    "coordinates",
    "polygon",
    "page",
    "pageindex",
    "pageid",
    "metadata",
    "extra",
    "rotation",
    "dimensions",
    "width",
    "height",
    "id",
    "type",
    "image",
    "images",
  ].includes(normalized);
};

// --------------------------------------------------
// RECURSIVE OCR EXTRACTION
// Handles:
// 1. Flat objects
// 2. Nested objects
// 3. Arrays
// 4. Arrays inside objects
// 5. Objects inside arrays
// 6. value/text/content wrappers
// --------------------------------------------------

const collectOcrFields = (
  data: any,
  result: OcrField[] = [],
  currentPath = "",
  parentKey = ""
): OcrField[] => {
  console.log("collectOcrFields called with data:", data, "currentPath:", currentPath, "parentKey:", parentKey);
  if (data === null || data === undefined) {
    return result;
  }

  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "object" && parsed !== null) {
          return collectOcrFields(
            parsed,
            result,
            currentPath,
            parentKey
          );
        }
      } catch {
        // Keep ordinary OCR text as a leaf value.
      }
    }
  }

  // Primitive values
  if (
    typeof data === "string" ||
    typeof data === "number"
  ) {
    const value = cleanOcrText(data);

    if (value) {
      const key =
        parentKey ||
        currentPath.split(".").pop() ||
        "";

      result.push({
        key,
        normalizedKey: normalizeKey(key),
        path: currentPath,
        value,
      });
    }

    return result;
  }

  // Arrays
  if (Array.isArray(data)) {
    data.forEach((item, index) => {
      collectOcrFields(
        item,
        result,
        `${currentPath}[${index}]`,
        parentKey
      );
    });

    return result;
  }

  if (typeof data !== "object") {
    return result;
  }

  // Common OCR value wrappers
  const wrapperKeys = [
    "value",
    "text",
    "content",
    "raw_text",
    "extracted_text",
    "formatted_value",
  ];

  const wrapperKey = wrapperKeys.find(
    key =>
      Object.prototype.hasOwnProperty.call(data, key) &&
      data[key] !== null &&
      data[key] !== undefined
  );

  if (wrapperKey) {
    const labelKey = ["key", "label", "field", "type"].find(
      key =>
        typeof data[key] === "string" &&
        cleanOcrText(data[key])
    );
    const semanticKey =
      (labelKey && cleanOcrText(data[labelKey])) ||
      parentKey ||
      currentPath.split(".").pop() ||
      "";

    collectOcrFields(
      data[wrapperKey],
      result,
      `${currentPath}.${wrapperKey}`,
      semanticKey
    );

    // Also inspect other nested properties
    Object.entries(data).forEach(([key, value]) => {
      if (
        key !== wrapperKey &&
        !isMetadataKey(key) &&
        value !== null &&
        typeof value === "object"
      ) {
        collectOcrFields(
          value,
          result,
          `${currentPath}.${key}`,
          key
        );
      }
    });

    return result;
  }

  // Normal objects
  Object.entries(data).forEach(([key, value]) => {
    if (isMetadataKey(key)) return;

    const nextPath = currentPath
      ? `${currentPath}.${key}`
      : key;

    collectOcrFields(
      value,
      result,
      nextPath,
      key
    );
  });

  return result;
};

// --------------------------------------------------
// ALIAS MATCHING
// Exact match gets priority over partial matching.
// --------------------------------------------------

const getAliasScore = (
  field: OcrField,
  aliases: string[]
): number => {
  let bestScore = 0;

  const key = field.normalizedKey;
  const path = normalizeKey(field.path);
  const pathSegments = field.path
    .split(/[.[\]]+/)
    .map(normalizeKey);

  aliases.forEach(alias => {
    const normalizedAlias = normalizeKey(alias);

    if (!normalizedAlias) return;
    if (
      normalizedAlias === "name" &&
      /company|organization|organisation|business|firm|employer|supplier|vendor|corporation|brand/i.test(
        path
      )
    ) {
      return;
    }

    if (key === normalizedAlias) {
      bestScore = Math.max(bestScore, 100);
    } else if (
      key === "name" &&
      pathSegments.includes(normalizedAlias)
    ) {
      bestScore = Math.max(bestScore, 90);
    } else if (path.endsWith(normalizedAlias)) {
      bestScore = Math.max(bestScore, 90);
    } else if (
      normalizedAlias.length >= 5 &&
      key.startsWith(normalizedAlias) &&
      ["name", "id", "no", "number", "address", "phone", "mobile", "email", "url", "website", "1", "2"]
        .includes(key.slice(normalizedAlias.length))
    ) {
      bestScore = Math.max(bestScore, 70);
    }
  });

  return bestScore;
};

const findField = (
  fields: OcrField[],
  aliases: string[],
  used: Set<number>
): string => {
  let bestIndex = -1;
  let bestScore = 0;

  fields.forEach((field, index) => {
    if (used.has(index)) return;

    const score = getAliasScore(field, aliases);

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  if (bestIndex === -1) return "";

  used.add(bestIndex);

  return fields[bestIndex].value;
};

const findAllFields = (
  fields: OcrField[],
  aliases: string[]
): string[] => {
  const matches = fields
    .map((field, index) => ({
      value: field.value,
      score: getAliasScore(field, aliases),
      index,
    }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return uniqueValues(matches.map(item => item.value));
};

const uniqueValues = (values: string[]): string[] => {
  const seen = new Set<string>();

  return values
    .map(value => cleanOcrText(value))
    .filter(value => {
      const normalized = value.toLocaleLowerCase();
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
};

const uniquePhones = (values: string[]): string[] => {
  const seen = new Set<string>();

  return values
    .map(value => cleanOcrText(value))
    .filter(value => {
      const normalized = value.replace(/\D/g, "");
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
};

const splitPhoneCandidate = (value: string): string[] => {
  const normalized = value.replace(/[^\d+]/g, "");
  const digits = normalized.replace(/\D/g, "");

  if (digits.length < 7) return [];
  if (digits.length <= 15) return [normalized];

  const chunkCount = Math.ceil(digits.length / 15);
  const chunkSize = Math.ceil(digits.length / chunkCount);
  const chunks: string[] = [];

  for (let index = 0; index < digits.length; index += chunkSize) {
    chunks.push(digits.slice(index, index + chunkSize));
  }

  if (chunks.some(chunk => chunk.length < 7 || chunk.length > 15)) {
    return [];
  }

  return chunks.map(chunk => `${normalized.startsWith("+") ? "+" : ""}${chunk}`);
}; 

const extractAddress = (fields: OcrField[]): string => {

  const fullAddressAliases = [
    // General Address
    "fulladdress",
    "completeaddress",
    "formattedaddress",
    "address",
    "addressdetails",
    "addressdetail",
    "fulladdr",
    "completeaddr",
    "mailingaddress",
    "contactaddress",
    "physicaladdress",
    "postaladdress",
    "locationaddress",
    "permanentaddress",
    "currentaddress",
    "presentaddress",
    "residentialaddress",
    "communicationaddress",
    "correspondenceaddress",
    "localaddress",
    "primaryaddress",
    "secondaryaddress",
    "alternateaddress",
    "otheraddress",
    "mainaddress",
    "homeaddress",
    "workaddress",
    "streetaddress",
    "landaddress",
    "siteaddress",

    // Business / Company
    "businessaddress",
    "officeaddress",
    "companyaddress",
    "organizationaddress",
    "organisationaddress",
    "corporateaddress",
    "registeredaddress",
    "headofficeaddress",
    "branchaddress",
    "branchofficeaddress",
    "businesslocation",
    "companylocation",
    "officelocation",
    "organizationlocation",
    "organisationlocation",
    "corporatelocation",
    "registeredofficeaddress",
    "principalofficeaddress",
    "principalbusinessaddress",
    "businessregisteredaddress",
    "companyregisteredaddress",
    "firmaddress",
    "firmofficeaddress",
    "enterpriseaddress",
    "workplaceaddress",
    "factoryaddress",
    "warehouseaddress",
    "godownaddress",
    "shopaddress",
    "storeaddress",
    "showroomaddress",
    "headquarteraddress",
    "headquartersaddress",
    "hqaddress",

    // Billing / Shipping
    "billingaddress",
    "billaddress",
    "invoiceaddress",
    "invoicingaddress",
    "shippingaddress",
    "shipaddress",
    "deliveryaddress",
    "dispatchaddress",
    "dispatchlocation",
    "destinationaddress",
    "senderaddress",
    "receiveraddress",
    "recipientaddress",
    "consigneeaddress",
    "consignoraddress",
    "vendoraddress",
    "supplieraddress",
    "customeraddress",
    "clientaddress",
    "buyeraddress",
    "selleraddress",
    "purchaseraddress",
    "paymentaddress",
    "transactionaddress",

    // Address Components / Variations
    "addressline",
    "addressline1",
    "addressline2",
    "addressline3",
    "addressline4",
    "addresslineone",
    "addresslinetwo",
    "addresslinethree",
    "addresslinefour",
    "address1",
    "address2",
    "address3",
    "address4",
    "addr1",
    "addr2",
    "addr3",
    "addr4",
    "addrline1",
    "addrline2",
    "addrline3",
    "addrline",
    "street",
    "streetname",
    "streetdetails",
    "buildingaddress",
    "buildingname",
    "buildingnumber",
    "housenumber",
    "houseaddress",
    "flataddress",
    "apartmentaddress",
    "unitaddress",
    "flooraddress",
    "plotaddress",
    "plotnumber",
    "landmarkaddress",
    "nearbyaddress",

    // Geographic / Location
    "location",
    "locationdetails",
    "full_location",
    "geolocation",
    "geographicaddress",
    "geographicaladdress",
    "placeaddress",
    "place",
    "cityaddress",
    "districtaddress",
    "stateaddress",
    "countryaddress",
    "regionaddress",
    "areaaddress",
    "localityaddress",
    "suburbaddress",
    "villageaddress",
    "townaddress",
    "pincodeaddress",
    "zipcodeaddress",
    "postalcodeaddress",
    "mapaddress",
    "googlemapaddress",
    "coordinatesaddress",

    // Tax / Legal / Official
    "gstaddress",
    "gstregisteredaddress",
    "gstregistrationaddress",
    "taxaddress",
    "taxpayeraddress",
    "legaladdress",
    "officialaddress",
    "statutoryaddress",
    "licenceaddress",
    "licenseaddress",
    "registrationaddress",
    "incorporationaddress",
    "registeredplaceaddress",
    "placeofbusiness",
    "principalplaceofbusiness",
    "additionalplaceofbusiness",
    "businessplaceaddress",
    "communicationlocation",
    "registeredlocation",
    "legalentityaddress",

    // Contact / Personal
    "contactdetailsaddress",
    "personaddress",
    "individualaddress",
    "applicantaddress",
    "employeeaddress",
    "employeraddress",
    "directoraddress",
    "owneraddress",
    "proprietoraddress",
    "partneraddress",
    "authorizedpersonaddress",
    "correspondenceaddr",
    "residenceaddress",
    "livingaddress",
    "nativeaddress",
    "familyaddress",

    // International / Other
    "mailaddr",
    "postaladdr",
    "physicaladdr",
    "businessaddr",
    "officeaddr",
    "companyaddr",
    "homeaddr",
    "workaddr",
    "shippingaddr",
    "billingaddr",
    "deliveryaddr",
    "registeredaddr",
    "permanentaddr",
    "currentaddr",
    "presentaddr",
    "fulladdressdetails",
    "completeaddressdetails",
    "formattedaddr",
    "fullpostaladdress",
    "fullphysicaladdress",
    "fullbusinessaddress",
    "fullcompanyaddress",
    "fullcontactaddress",
    "fullregisteredaddress",
    "fullmailingaddress",
    "fullresidentialaddress",
    "fullcommunicationaddress",
    "officeaddressdetails",
    "companyaddressdetails",
    "businessaddressdetails",
    "registeredaddressdetails",
    "addressinfo",
    "addressinformation",
    "addressvalue",
    "address_text",
    "full_address",
    "complete_address",
    "business_address",
    "company_address",
    "office_address",
    "registered_address",
    "postal_address",
    "physical_address",
    "mailing_address",
    "billing_address",
    "shipping_address",
    "delivery_address"
  ];


  const fullAddress = findAllFields(
    fields,
    fullAddressAliases
  );

  const complete = fullAddress.find(
    value => value.includes(",") || value.length > 25
  );

  if (complete) return complete;


  const addressAliases = [
    // Street
    "street",
    "streetname",
    "streetaddress",
    "streetno",
    "streetnumber",
    "streetdetails",
    "street1",
    "street2",
    "road",
    "roadname",
    "roadnumber",
    "roadaddress",
    "roadno",
    "crossroad",
    "mainroad",
    "subroad",
    "lane",
    "lanename",
    "lanenumber",
    "bylane",
    "byroad",
    "highway",
    "avenue",
    "avenueaddress",
    "boulevard",
    "drive",
    "path",
    "route",

    // Address Lines
    "addressline",
    "addressline1",
    "addressline2",
    "addressline3",
    "addressline4",
    "address1",
    "address2",
    "address3",
    "address4",
    "addr",
    "addr1",
    "addr2",
    "addr3",
    "addrline",
    "addrline1",
    "addrline2",
    "addressdetail",
    "addressdetails",
    "addresspart",
    "addressinfo",
    "addresscomponent",

    // Locality / Area
    "locality",
    "sublocality",
    "sublocalitylevel1",
    "sublocalitylevel2",
    "sublocalitylevel3",
    "area",
    "areaname",
    "areadetails",
    "neighborhood",
    "neighbourhood",
    "suburb",
    "localarea",
    "residentialarea",
    "commercialarea",
    "industrialarea",
    "zone",
    "zonename",
    "region",
    "regionname",
    "localregion",
    "community",
    "colony",
    "colonyname",
    "mohalla",
    "mohallaname",
    "pada",
    "faliya",
    "faliyaname",
    "localityname",
    "vistar",
    "areaaddress",

    // Landmark
    "landmark",
    "landmarks",
    "landmarkname",
    "nearbylandmark",
    "nearestlandmark",
    "locationlandmark",
    "referencepoint",
    "nearby",
    "near",
    "opposite",
    "behind",
    "beside",
    "adjacentto",
    "nearlocation",

    // District / City / Town / Village
    "district",
    "districtname",
    "districtcode",
    "city",
    "cityname",
    "citycode",
    "town",
    "townname",
    "village",
    "villagename",
    "villagenumber",
    "municipality",
    "municipalarea",
    "municipalcorporation",
    "corporation",
    "taluka",
    "taluk",
    "tehsil",
    "subdistrict",
    "subdistrictname",
    "mandal",
    "blockname",
    "panchayat",
    "gram",
    "gramname",
    "gramapanchayat",
    "nagarpalika",
    "nagarnigam",
    "ward",
    "wardnumber",
    "wardname",

    // State / Province / Country
    "state",
    "statename",
    "statecode",
    "province",
    "provincename",
    "regionstate",
    "country",
    "countryname",
    "countrycode",
    "countryregion",
    "nation",
    "nationality",
    "territory",
    "territoryname",
    "unionterritory",
    "unionterritoryname",

    // Postal / ZIP / PIN
    "postalcode",
    "postal",
    "postcode",
    "zipcode",
    "zip",
    "zip_code",
    "zip_code_value",
    "pincode",
    "pin",
    "pin_code",
    "pinno",
    "pinnumber",
    "postalnumber",
    "postalzone",
    "postalarea",
    "zipcodevalue",
    "postalcodevalue",
    "postofficecode",
    "postoffice",
    "postofficename",
    "deliverypostcode",

    // Flat / House / Apartment
    "flat",
    "flatno",
    "flatnumber",
    "flatname",
    "flataddress",
    "houseno",
    "housenumber",
    "housename",
    "house",
    "houseaddress",
    "home",
    "homeaddress",
    "doorno",
    "doornumber",
    "door",
    "doorname",
    "apartment",
    "apartmentno",
    "apartmentnumber",
    "apartmentname",
    "unit",
    "unitno",
    "unitnumber",
    "room",
    "roomno",
    "roomnumber",
    "residence",
    "residencenumber",
    "premises",
    "premisesnumber",

    // Building / Society / Complex
    "building",
    "buildingname",
    "buildingno",
    "buildingnumber",
    "buildingaddress",
    "block",
    "blockno",
    "blocknumber",
    "blockname",
    "wing",
    "wingname",
    "wingnumber",
    "tower",
    "towername",
    "towernumber",
    "floor",
    "floorno",
    "floornumber",
    "society",
    "societyname",
    "societyaddress",
    "housingcomplex",
    "housingcolony",
    "residentialcomplex",
    "residentialsociety",
    "complex",
    "complexname",
    "complexaddress",
    "projectname",
    "projectaddress",
    "phase",
    "phasename",
    "sector",
    "sectorname",
    "sectornumber",
    "plot",
    "plotno",
    "plotnumber",
    "plotname",
    "survey",
    "surveynumber",
    "gatnumber",
    "khasranumber",

    // Indian Address Specific
    "post",
    "postname",
    "postofficeaddress",
    "talukname",
    "tehsilname",
    "districtaddress",
    "cityaddress",
    "stateaddress",
    "countryaddress",
    "gramaddress",
    "villageaddress",
    "panchayatname",
    "policestation",
    "policestationname",
    "chowk",
    "chowkname",
    "circle",
    "circlename",
    "cross",
    "mainstreet",
    "falia",
    "marg",
    "margname",
    "nagar",
    "nagarname",
    "societyno",
    "householdnumber",

    // Common Variations
    "location",
    "locationname",
    "locationdetails",
    "place",
    "placename",
    "placeofresidence",
    "residentiallocation",
    "geolocation",
    "geographicalarea",
    "addresslocation",
    "contactlocation",
    "presentlocation",
    "currentlocation",
    "permanentlocation",
    "deliverylocation",
    "mailinglocation",
    "physicaladdress",
    "fulladdress",
    "completeaddress",
    "formattedaddress"
  ];


  const addressParts = findAllFields(
    fields,
    addressAliases
  );

  const result = uniqueValues(addressParts);

  if (result.length) {
    return result.join(", ");
  }

  return fullAddress[0] || "";
};

// --------------------------------------------------
// MAIN REDUCTO MAPPER
// --------------------------------------------------


const mapReductoDataToForm = (response: any) => {
  const ocrData =
    response?.result ??
    response?.data ??
    response;

  const fields = collectOcrFields(ocrData);

  const used = new Set<number>();
 
  const drivername = findField(
    fields,
    [
      // General Full Name
      "drivername",
      "driver_name",
      "fullname",
      "full_name",
      "name",
      "personname",
      "person_name",
      "complete_name",
      "completename",
      "displayname",
      "display_name",
      "legalname",
      "legal_name",
      "officialname",
      "individualname",
      "individual_name",

      // Driving Licence Holder
      "licenseholdername",
      "licenceholdername",
      "license_holder_name",
      "licence_holder_name",
      "holdername",
      "holder_name",
      "nameofholder",
      "name_of_holder",
      "licensename",
      "licencename",
      "dlholdername",
      "dl_holder_name",
      "dlname",
      "dl_name",
      "drivinglicensename",
      "drivinglicencename",
      "driving_license_name",
      "driving_licence_name",
      "drivinglicenseholdername",
      "drivinglicenceholdername",
      "cardholdername",
      "card_holder_name",

      // Applicant Details
      "applicantname",
      "applicant_name",
      "applicantfullname",
      "applicant_full_name",
      "nameofapplicant",
      "name_of_applicant",
      "personaldetailsname",
      "registeredname",
      "registered_name",
      "customername",
      "individualfullname",

      // Indian Driving Licence Variations
      "nameasondl",
      "name_as_on_dl",
      "nameondl",
      "name_on_dl",
      "nameasondrivinglicence",
      "nameasondrivinglicense",
      "nameasperlicense",
      "nameasperlicence",
      "nameasperdl",
      "nameasperrecords",
      "nameinenglish",
      "englishname",
      "nameenglish",
      "givennameandlastname",
      "firstandlastname",
      "firstnameandlastname",
      "fullapplicantname",
      "fullholdername",
      "driverfullname",
      "licenseholderfullname",
      "licenceholderfullname",
      "holderfullname",
      "personfullname"
    ],
    used
  );

  const address = Array.isArray(ocrData?.address_lines)
  ? ocrData.address_lines
      .map((item: any) => item?.line?.value?.trim())
      .filter(Boolean)
      .join(" ")
  : extractAddress(fields);

  const mobileno = findField(
    fields,
    [
      // Mobile Number
      "mobileno",
      "mobile",
      "mobilenumber",
      "mobile_number",
      "mobilenumber1",
      "mobileno1",
      "mobile1",
      "contactnumber",
      "contactno",
      "contact_number",
      "contactno1",
      "phonenumber",
      "phone_number",
      "phoneno",
      "phone",
      "telephone",
      "telephoneno",
      "telephone_number",

      // Applicant / Driver Contact
      "applicantmobile",
      "applicant_mobile",
      "applicantmobileno",
      "applicantmobilenumber",
      "applicantphone",
      "applicant_phone",
      "applicantcontact",
      "applicantcontactnumber",
      "driverphone",
      "drivermobile",
      "driver_mobile",
      "drivermobileno",
      "holdermobile",
      "holder_mobile",
      "holdermobileno",
      "licenseholdermobile",
      "licenceholdermobile",
      "licenseholdermobileno",
      "licenceholdermobileno",
      "registeredmobile",
      "registeredmobileno",
      "registeredphone",

      // Additional Variations
      "primarymobile",
      "primary_mobile",
      "primaryphone",
      "personalphone",
      "personal_mobile",
      "contactmobile",
      "contactmobile1",
      "mobilecontact",
      "mobilenumberprimary",
      "phoneprimary",
      "cellphone",
      "cellnumber",
      "handphone",
      "smsnumber",
      "phonenumber1",
      "phone1",
      "telephone1",
      "contact1"
    ],
    used
  );

  const state = findField(
    fields,
    [
      // State
      "state",
      "statename",
      "state_name",
      "statecode",
      "state_code",
      "stateofresidence",
      "residencestate",
      "residence_state",
      "permanentstate",
      "permanent_state",
      "presentstate",
      "currentstate",
      "current_state",
      "applicantstate",
      "applicant_state",
      "driverstate",
      "holderstate",
      "addressstate",
      "address_state",

      // Licence Issuing State
      "issuingstate",
      "issuing_state",
      "licensingstate",
      "licensing_state",
      "licenseissuingstate",
      "licenceissuingstate",
      "stateofissue",
      "state_of_issue",
      "registrationstate",
      "registeredstate",
      "transportstate",
      "rto_state",
      "rtostate",
      "stateauthority",
      "statejurisdiction",
      "jurisdictionstate",
      "statejurisdictionname",
      "issuingauthoritystate",
      "licensingauthoritystate",

      // Indian State Variations
      "statenameindia",
      "india_state",
      "indianstate",
      "stateut",
      "stateorunionterritory",
      "unionterritory",
      "union_territory"
    ],
    used
  );

  const rto = findField(
    fields,
    [
      // RTO
      "rto",
      "rtoname",
      "rto_name",
      "rtocode",
      "rto_code",
      "rtolocation",
      "rto_location",
      "rtoaddress",
      "rto_address",
      "rtooffice",
      "rto_office",
      "rtoauthority",
      "rto_authority",
      "rtonumber",
      "rto_number",

      // Regional Transport Office
      "regionaltransportoffice",
      "regional_transport_office",
      "regionaltransportauthority",
      "regional_transport_authority",
      "regionaltransportofficecode",
      "regionaltransportofficename",
      "transportoffice",
      "transport_office",
      "transportauthority",
      "transport_authority",
      "transportdepartment",
      "transport_department",

      // Licensing Authority
      "licensingauthority",
      "licensing_authority",
      "licensingauthorityname",
      "licensingauthoritycode",
      "licenseauthority",
      "licenceauthority",
      "license_authority",
      "licence_authority",
      "issuingauthority",
      "issuing_authority",
      "issuingauthorityname",
      "issuingauthoritycode",
      "registeringauthority",
      "registering_authority",
      "competentauthority",
      "competent_authority",

      // DTO / ARTO
      "dto",
      "dtoname",
      "dtocode",
      "dtooffice",
      "dto_office",
      "arto",
      "artoname",
      "artocode",
      "artoffice",
      "subrto",
      "sub_rto",
      "motorvehicleoffice",
      "motorvehiclesdepartment",
      "motorvehiclesauthority",
      "mvdepartment",
      "mvauthority",

      // Licence Authority Details
      "authority",
      "authorityname",
      "authoritycode",
      "officecode",
      "office_name",
      "officeaddress",
      "licensingoffice",
      "licensing_office",
      "issuingoffice",
      "issuing_office",
      "registrationoffice",
      "registration_office",
      "dlissuingauthority",
      "dl_issuing_authority",
      "drivinglicensingauthority",
      "transportlicensingauthority"
    ],
    used
  );

  const licno = findField(
    fields,
    [
      // Licence Number
      "licno",
      "lic_no",
      "licenceno",
      "licenseno",
      "license_no",
      "licence_no",
      "licensenumber",
      "licencenumber",
      "license_number",
      "licence_number",
      "licensenumberindia",
      "licencenumberindia",
      "licensenumber1",
      "licencenumber1",

      // Driving Licence Number
      "drivinglicenseno",
      "drivinglicenceno",
      "drivinglicensenumber",
      "drivinglicencenumber",
      "driving_license_number",
      "driving_licence_number",
      "drivinglicensenumberindia",
      "drivinglicencenumberindia",
      "dlno",
      "dl_no",
      "dlnumber",
      "dl_number",
      "dl",
      "dlserialnumber",
      "dl_serial_number",
      "dldocumentnumber",
      "dl_document_number",

      // Card / Document Number
      "documentnumber",
      "document_number",
      "documentno",
      "document_no",
      "cardnumber",
      "card_number",
      "cardno",
      "card_no",
      "licensenumbertext",
      "licencenumbertext",
      "registrationnumber",
      "registration_number",
      "idnumber",
      "id_number",
      "identitynumber",
      "identity_number",

      // Indian DL Variations
      "licenseid",
      "licenceid",
      "drivinglicenseid",
      "drivinglicenceid",
      "licensenumberasprinted",
      "licencenumberasprinted",
      "licensenumberoncard",
      "licencenumberoncard",
      "numberoflicense",
      "numberoflicence",
      "licensecardnumber",
      "licencecardnumber",
      "applicationlicenseno",
      "applicationlicenceno",
      "dlregistrationnumber",
      "dlregistrationno",
      "transportlicensenumber",
      "motorvehiclelicensenumber"
    ],
    used
  );

  const licvalidtill = findField(
    fields,
    [
      // General Validity
      "licvalidtill",
      "lic_valid_till",
      "validtill",
      "valid_till",
      "validity",
      "validitydate",
      "validity_date",
      "validuntil",
      "valid_until",
      "validupto",
      "valid_up_to",
      "validityupto",
      "validity_up_to",
      "expirydate",
      "expiry_date",
      "expirationdate",
      "expiration_date",
      "dateofexpiry",
      "date_of_expiry",
      "expiredate",
      "expire_date",
      "validityenddate",
      "validity_end_date",
      "enddate",
      "end_date",

      // Licence Validity
      "licensevalidity",
      "licencevalidity",
      "license_validity",
      "licence_validity",
      "licensevalidtill",
      "licencevalidtill",
      "licensevaliduntil",
      "licencevaliduntil",
      "licenseexpirydate",
      "licenceexpirydate",
      "license_expiry_date",
      "licence_expiry_date",
      "licencevaliditydate",
      "licensevaliditydate",
      "drivinglicensevalidity",
      "drivinglicencevalidity",
      "drivinglicensevalidtill",
      "drivinglicencevalidtill",
      "drivinglicenseexpiry",
      "drivinglicenceexpiry",
      "dlvalidity",
      "dlvalidtill",
      "dlvaliduntil",
      "dlexpirydate",
      "dl_expiry_date",

      // Transport / Non-Transport Validity
      "validitytransport",
      "validity_transport",
      "transportvalidity",
      "transport_validity",
      "transportvaliditydate",
      "transportvaliduntil",
      "validitynontransport",
      "validity_non_transport",
      "nontransportvalidity",
      "non_transport_validity",
      "nontransportvaliditydate",
      "nontransportvaliduntil",
      "nontransportexpirydate",
      "transportexpirydate",

      // Date Variations
      "validitydateoflicense",
      "validitydateoflicence",
      "dateofvalidity",
      "date_of_validity",
      "validthrough",
      "valid_through",
      "validityperiodend",
      "validity_period_end",
      "licencevalidityenddate",
      "licensevalidityenddate",
      "drivinglicencevaliditydate",
      "drivinglicensevaliditydate",
      "cardvalidity",
      "cardexpiry",
      "cardexpirydate"
    ],
    used
  );

  const licimg = findField(
    fields,
    [
      // Licence Image
      "licimg",
      "lic_img",
      "licenseimage",
      "licenceimage",
      "license_image",
      "licence_image",
      "drivinglicenseimage",
      "drivinglicenceimage",
      "driving_license_image",
      "driving_licence_image",
      "dlimage",
      "dl_image",
      "dlimg",
      "dl_img",

      // Front / Back Image
      "licensefrontimage",
      "licencefrontimage",
      "license_front_image",
      "licence_front_image",
      "dlfrontimage",
      "dl_front_image",
      "licensebackimage",
      "licencebackimage",
      "license_back_image",
      "licence_back_image",
      "dlbackimage",
      "dl_back_image",
      "frontimage",
      "front_image",
      "backimage",
      "back_image",

      // Document / Card Image
      "documentimage",
      "document_image",
      "documentimg",
      "cardimage",
      "card_image",
      "cardimg",
      "identityimage",
      "identity_image",
      "idimage",
      "id_image",
      "licensephoto",
      "licencephoto",
      "license_photo",
      "licence_photo",
      "dlphoto",
      "dl_photo",
      "drivinglicensephoto",
      "drivinglicencephoto",

      // Attachment / File
      "licenseattachment",
      "licenceattachment",
      "dlattachment",
      "documentattachment",
      "documentfile",
      "licensefile",
      "licencefile",
      "dlfile",
      "uploadedimage",
      "uploaded_image",
      "uploadedfile",
      "uploaded_file",
      "attachment",
      "attachmenturl",
      "imageurl",
      "image_url",
      "photourl",
      "fileurl",
      "file_url",
      "documenturl"
    ],
    used
  );
const nameParts = (drivername || "").trim().split(/\s+/).filter(Boolean);

const firstname = nameParts[0] || "";
const lastname = nameParts.length > 1
  ? nameParts.slice(1).join(" ")
  : "";
  const mappedResult = {
    firstname,
    lastname,
    drivername,
    address,
    mobileno,
    state,
    rto,
    licno,
    licvalidtill,
  };

  return mappedResult;
};


const formFieldAliases: Record<string, string[]> = {
  firstname: [
    "firstname",
    "first_name",
    "givenname",
    "given_name",
    "fname",
    "first",
    "applicantfirstname",
    "licenseholderfirstname",
    "driverfirstname",
    "holderfirstname",
  ],

  lastname: [
    "lastname",
    "last_name",
    "surname",
    "familyname",
    "family_name",
    "lname",
    "last",
    "applicantlastname",
    "licenseholderlastname",
    "driverlastname",
    "holderlastname",
  ],

  drivername: [
    "drivername",
    "driver_name",
    "fullname",
    "full_name",
    "name",
    "applicantname",
    "applicant_name",
    "licenseholdername",
    "licenceholdername",
    "holdername",
    "cardholdername",
    "personname",
    "drivinglicensename",
    "drivinglicenceholdername",
    "dlholdername",
  ],

  address: [
    "address",
    "fulladdress",
    "full_address",
    "residentialaddress",
    "residenceaddress",
    "permanentaddress",
    "presentaddress",
    "currentaddress",
    "communicationaddress",
    "postaladdress",
    "applicantaddress",
    "licenseholderaddress",
    "licenceholderaddress",
    "holderaddress",
    "addressline",
    "addressline1",
    "addressline2",
    "streetaddress",
    "village",
    "cityaddress",
  ],

  mobileno: [
    "mobileno",
    "mobile",
    "mobilenumber",
    "mobile_number",
    "mobileno1",
    "mobilenumber1",
    "phone",
    "phoneno",
    "phonenumber",
    "telephone",
    "telephoneno",
    "contactnumber",
    "contactno",
    "contactphone",
    "applicantmobile",
    "applicantmobileno",
    "applicantphone",
    "holdermobile",
    "licenseholdermobile",
    "licenceholdermobile",
    "registeredmobile",
    "primarymobile",
  ],

  state: [
    "state",
    "statename",
    "state_name",
    "applicantstate",
    "residencestate",
    "permanentstate",
    "currentstate",
    "addressstate",
    "issuingstate",
    "licensingstate",
    "stateofissue",
    "statecode",
    "state_code",
  ],

  rto: [
    "rto",
    "rtoname",
    "rto_name",
    "rtocode",
    "rto_code",
    "rtolocation",
    "rtoaddress",
    "regionaltransportoffice",
    "regionaltransportauthority",
    "transportoffice",
    "licensingauthority",
    "licensing_authority",
    "issuingauthority",
    "issuing_authority",
    "registeringauthority",
    "dto",
    "dtooffice",
  ],

  licno: [
    "licno",
    "licenceno",
    "licenseno",
    "licensenumber",
    "licencenumber",
    "licence_number",
    "license_number",
    "drivinglicenseno",
    "drivinglicenceno",
    "drivinglicensenumber",
    "drivinglicencenumber",
    "dlno",
    "dl_no",
    "dlnumber",
    "dl_number",
    "licensenumberindia",
    "licencenumberindia",
    "applicationlicenseno",
    "documentnumber",
    "cardnumber",
  ],

  licvalidtill: [
    "licvalidtill",
    "licencevalidtill",
    "licensevalidtill",
    "licencevalidity",
    "licensevalidity",
    "licencevaliditydate",
    "licensevaliditydate",
    "validtill",
    "validitydate",
    "validuntil",
    "validupto",
    "validity",
    "expirydate",
    "expirationdate",
    "dateofexpiry",
    "licenceexpirydate",
    "licenseexpirydate",
    "dlvalidity",
    "dlvalidtill",
    "drivinglicencevalidity",
    "drivinglicensevalidity",
    "nontransportvalidity",
    "transportvalidity",
  ],

  
};

const nonEmptyOcrValues = (
  values: Record<string, any>
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) =>
        value !== "" &&
        value !== null &&
        value !== undefined
    )
  );

const bindOcrValuesToControls = (
  values: Record<string, string>,
  controls: any[]
): Record<string, string> => {
  if (!Array.isArray(controls) || controls.length === 0) {
    return values;
  }

  const result = { ...values };
  const assignedControlFields = new Set<string>();

  Object.entries(formFieldAliases).forEach(([valueKey, aliases]) => {
    const value = values[valueKey];
    if (!value) return;

    const normalizedAliases = new Set(
      aliases.map(alias => normalizeKey(alias))
    );
    const control = controls.find(candidate => {
      const field = String(candidate?.field || "");
      const title = String(candidate?.fieldtitle || "");
      const normalizedField = normalizeKey(field);
      const normalizedTitle = normalizeKey(title);

      return (
        field &&
        !assignedControlFields.has(field) &&
        (
          normalizedAliases.has(normalizedField) ||
          normalizedAliases.has(normalizedTitle)
        )
      );
    });

    if (!control?.field) return;

    result[control.field] = value;
    assignedControlFields.add(control.field);

    if (control.field !== valueKey) {
      delete result[valueKey];
    }
  });

  if (values.name && result.name) {
    const findControl = (aliases: string[]) =>
      controls.find(candidate =>
        [candidate?.field, candidate?.fieldtitle]
          .filter(Boolean)
          .some(value =>
            aliases.includes(normalizeKey(String(value)))
          )
      );
    const firstNameControl = findControl(["firstname", "givenname"]);
    const lastNameControl = findControl([
      "lastname",
      "familyname",
      "surname",
    ]);

    if (firstNameControl?.field && lastNameControl?.field) {
      const nameParts = values.name.trim().split(/\s+/);
      const middleNameControl = findControl(["middlename"]);

      result[firstNameControl.field] = nameParts[0] || "";
      if (middleNameControl?.field && nameParts.length > 2) {
        result[middleNameControl.field] = nameParts
          .slice(1, -1)
          .join(" ");
      }
      result[lastNameControl.field] =
        nameParts.length > 1
          ? middleNameControl?.field && nameParts.length > 2
            ? nameParts[nameParts.length - 1]
            : nameParts.slice(1).join(" ")
          : "";
      delete result.name;
    }
  }

  return result;
};

// --------------------------------------------------
// MAIN COMPONENT
// --------------------------------------------------

const DevDrivinglicenceView = ({
  setValue,
  controls,
  item,
  baseLink,
  infoData,
  isFromInvoiceReader = false,
  setFormValues
}: any) => {
  const navigation = useNavigation();

  console.log("BusinessCardView isFromInvoiceReader:", isFromInvoiceReader);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [base64, setBase64] = useState<string | false>(false);
  const [cacheBuster, setCacheBuster] = useState(Date.now());
  const [showPicker, setShowPicker] = useState(false);
  const [scanLoader, setScanLoader] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [loadingLarge, setLoadingLarge] = useState(false);
  const [invoiceData, setInvoiceData] = useState<any>(null);

  const { t } = useTranslations();
  const { height, width } = useWindowDimensions();

  const isIpad =
    (Platform.OS === "ios" && Platform.isPad) ||
    DeviceInfo.isTablet() ||
    Platform.isTV;

  const isLandscape = width > height;
  const theme = useAppSelector(state => state?.theme.mode);

  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  const lastScale = useRef<any>(1);
  const lastTranslate = useRef({ x: 0, y: 0 });

  // --------------------------------------------------
  // IMAGE URI
  // --------------------------------------------------

  const getImageUri = (type: "small" | "large") => {
    const base =
      imageUri ||
      `${baseLink}fileupload/1/${infoData?.tableName}/${infoData?.id}/${item?.text}`;

    return `${base}?cb=${cacheBuster}`;
  };

  // --------------------------------------------------
  // ZOOM
  // --------------------------------------------------

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,

      onPanResponderMove: (evt, gesture) => {
        if (gesture.numberActiveTouches === 1) {
          translateX.setValue(
            lastTranslate.current.x + gesture.dx
          );

          translateY.setValue(
            lastTranslate.current.y + gesture.dy
          );
        } else if (gesture.numberActiveTouches === 2) {
          const touches = evt.nativeEvent.touches;

          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;

          const distance = Math.sqrt(dx * dx + dy * dy);

          if (!lastScale.currentDistance) {
            lastScale.currentDistance = distance;
          }

          const scaleFactor =
            distance / lastScale.currentDistance;

          scale.setValue(
            Math.max(
              1,
              Math.min(
                3,
                lastScale.current * scaleFactor
              )
            )
          );
        }
      },

      onPanResponderRelease: (_, gesture) => {
        lastTranslate.current.x += gesture.dx;
        lastTranslate.current.y += gesture.dy;

        lastScale.current = scale.__getValue();
        lastScale.currentDistance = undefined;
      },
    })
  ).current;

  const zoomIn = () => {
    scale.setValue(
      Math.min(3, scale.__getValue() + 0.2)
    );

    lastScale.current = scale.__getValue();
  };

  const zoomOut = () => {
    scale.setValue(
      Math.max(1, scale.__getValue() - 0.2)
    );

    lastScale.current = scale.__getValue();
  };

  const resetZoom = () => {
    scale.setValue(1);
    translateX.setValue(0);
    translateY.setValue(0);

    lastTranslate.current = { x: 0, y: 0 };
    lastScale.current = 1;
  };

  // --------------------------------------------------
  // PERMISSION
  // --------------------------------------------------

  const checkPermission = async (
    type: "camera" | "gallery"
  ) => {
    if (type === "gallery") return true;

    let permission: any;

    if (Platform.OS === "ios") {
      permission =
        type === "camera"
          ? PERMISSIONS.IOS.CAMERA
          : PERMISSIONS.IOS.PHOTO_LIBRARY;
    } else if (type === "camera") {
      permission = PERMISSIONS.ANDROID.CAMERA;
    }

    if (!permission) return false;

    const result = await check(permission);

    switch (result) {
      case RESULTS.GRANTED:
        return true;

      case RESULTS.DENIED: {
        const req = await request(permission);

        if (req === RESULTS.GRANTED) return true;

        Alert.alert(
          "Permission Required",
          `Please allow ${type} access to continue.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Go to Settings",
              onPress: () => openSettings(),
            },
          ]
        );

        return false;
      }

      case RESULTS.BLOCKED:
        Alert.alert(
          "Permission Blocked",
          `Please enable ${type} access from Settings.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Go to Settings",
              onPress: () => openSettings(),
            },
          ]
        );

        return false;

      case RESULTS.UNAVAILABLE:
        Alert.alert(
          "Feature Unavailable",
          `${type} permission is not available on this device.`
        );

        return false;

      default:
        return false;
    }
  };

  // --------------------------------------------------
  // CAMERA
  // --------------------------------------------------

  const pickFromCamera = async () => {
    const granted = await checkPermission("camera");

    if (!granted) return;

    setShowPicker(false);

    setTimeout(() => {
      navigation.navigate(
        "FaceCameraScreen" as never,
        {
          onCapture: async (photoPath: string) => {
            setTimeout(async () => {
              try {
                if (!photoPath) return;

                const originalUri =
                  photoPath.startsWith("file://")
                    ? photoPath
                    : `file://${photoPath}`;

                let resizedImage: any;

                try {
                  resizedImage =
                    await ImageResizer.createResizedImage(
                      originalUri,
                      800,
                      800,
                      "JPEG",
                      70,
                      0
                    );
                } catch (error) {
                  resizedImage =
                    await ImageResizer.createResizedImage(
                      originalUri,
                      600,
                      600,
                      "JPEG",
                      50,
                      0
                    );
                }

                const finalBase64 = await RNFS.readFile(
                  resizedImage.uri.replace("file://", ""),
                  "base64"
                );

                setCacheBuster(Date.now());

                const imageValue =
                  `${item?.field}.jpeg;data:image/jpeg;base64,${finalBase64}`;

                setBase64(imageValue);
                setValue({ [item?.field]: imageValue });

                setImageUri(resizedImage.uri);
              } catch (error) {
                console.log("Image Process Error:", error);
                setImageUri("");
              }
            }, 300);
          },

          isFromDashboard: false,
          isBackActive: true,
          isFromAttendance: false,
        } as never
      );
    }, 400);
  };

  // --------------------------------------------------
  // GALLERY
  // --------------------------------------------------

  const pickFromGallery = async () => {
    const granted = await checkPermission("gallery");

    if (!granted) return;

    setShowPicker(false);

    setTimeout(async () => {
      try {
        const res = await launchImageLibrary({
          mediaType: "photo",
          quality: 0.5,
          includeBase64: true,
        });

        if (res.didCancel) return;

        if (res.assets && res.assets.length > 0) {
          const asset = res.assets[0];

          if (!asset.uri) return;

          let uri = asset.uri;

          if (
            Platform.OS === "android" &&
            !uri.startsWith("file://")
          ) {
            uri = `file://${uri}`;
          }

          setCacheBuster(Date.now());

          const imageValue =
            `${item?.field}.jpeg;data:${asset.type};base64,${asset.base64}`;

          setBase64(imageValue);
          setValue({ [item?.field]: imageValue });

          setImageUri(uri);
        }
      } catch (error) {
        console.log("Gallery Error:", error);
      }
    }, 400);
  };

  // --------------------------------------------------
  // NORMAL BUSINESS CARD OCR
  // --------------------------------------------------

  const parseCard = (text: string): any => {
    let cleanText = text
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[|]/g, "I")
      .replace(/\s*@\s*/g, "@")
      .replace(/\s*\.\s*/g, ".")
      .replace(/\s{2,}/g, " ")
      .trim();

    const lines = cleanText
      .split(/\n|\\n/)
      .map(line => line.trim())
      .filter(Boolean);
const result: any = {
  firstname: "",
  lastname: "",
  drivername: "",
  address: "",
  mobileno: "",
  state: "",
  rto: "",
  licno: "",
  licvalidtill: "",
  [item?.field]: base64,
};

    // Emails
    const emailRegex =
      /\b[A-Za-z0-9._%+-]+ *@ *[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

    const emails = uniqueValues([
      ...cleanText.matchAll(emailRegex),
    ].map(e => e[0].replace(/\s+/g, "")));

    result.emailid = emails[0] || "";
    result.emailid2 = emails[1] || "";

    // Phones
    const phoneRegex = /(\+?\d[\d\s().-]{7,}\d)/g;

    const phones = [
      ...cleanText.matchAll(phoneRegex),
    ]
      .flatMap(p => splitPhoneCandidate(p[0]));

    const normalizedPhones = uniquePhones(phones);

    result.mobileno = normalizedPhones[0] || "";
    result.mobileno2 = normalizedPhones[1] || "";

    // Website
    const webRegex =
      /\b((https?:\/\/|www\.)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(?:[\/\w.-]*)?\b/g;

    const invalidDomains = [
      "gmail.com",
      "yahoo.com",
      "hotmail.com",
      "outlook.com",
      "rediffmail.com",
      "icloud.com",
      "protonmail.com",
      "zoho.com",
      "mail.com",
      "yandex.com",
      "aol.com",
      "msn.com",
    ];

    let websites = [
      ...cleanText.matchAll(webRegex),
    ]
      .map(w =>
        w[0]
          .replace(/[-–—;,]+$/g, "")
          .replace(
            /\s+(pvt|ltd|private|limited|company|solutions?|technologies|systems?).*/i,
            ""
          )
          .replace(/^https?:\/\//i, "")
          .replace(/^\/+|\/+$/g, "")
          .trim()
      )
      .filter(
        w =>
          (w.startsWith("www.") ||
            w.startsWith("http") ||
            w.startsWith("https")) &&
          /\.[a-z]{2,}$/i.test(w) &&
          !invalidDomains.some(domain =>
            w.toLowerCase().includes(domain)
          )
      );

    if (!websites.length && result.emailid) {
      const domain = result.emailid
        .split("@")[1]
        ?.toLowerCase();

      if (
        domain &&
        domain.includes(".") &&
        !invalidDomains.includes(domain)
      ) {
        websites.push(`www.${domain}`);
      }
    }

    websites = [...new Set(websites)];

    result.website = websites[0] || "";

    // Keywords
    const jobKeywords =
      /(engineer|developer|manager|director|designer|consultant|executive|officer|lead|analyst|specialist|founder|owner|ceo|cto|cfo|coo|president|partner|architect|product|project|marketing|sales|business|finance|hr|trainer|supervisor|administrator|head|chairman|chairperson|chief|vice\s*president|vp|team\s*lead|technical\s*lead|intern|apprentice|coordinator|support|technician|operator|advisor|representative|agent|principal|managing\s*director|associate|assistant\s*manager|accountant|auditor|recruiter|researcher|strategist|planner|senior|junior)/i;

    const companyKeywords =
      /(pvt|ltd|private|limited|inc|llp|corp|corporation|company|solutions?|system|systems?|technologies|technology|software|consultancy|consulting|industries|industry|group|enterprise|enterprises|services|service|agency|studio|infra|builders?|automation|manufacturing|consultants?|communications?|exports?|traders?|trade|marketing|networks?|digital|ventures?|logistics|construction|developers?|foods?|pharma|labs?|retail|education|academy|school|institute|college|foundation|trust|hospital|clinic|healthcare|finance|capital|bank|investment|motors?|auto|plastics?|chemicals?|electronics?|fashion|hardware|steel|cement|machinery|textiles?|interiors?|printing|media|events?|travels?|hospitality|telecom|robotics?|research)/i;

    // Company
    const companyCandidates = lines.map(
      (line, index) => {
        let score = 0;

        if (companyKeywords.test(line)) score += 3;
        if (line === line.toUpperCase()) score += 2;

        if (!/@|\d/.test(line) && line.length < 45) {
          score += 1;
        }

        if (index < 5) score += 1;

        return { text: line, score };
      }
    );

    const bestCompany = companyCandidates.sort(
      (a, b) => b.score - a.score
    )[0];

    if (bestCompany?.score > 2) {
      result.company = bestCompany.text;
    }

    // Name
    const nameCandidates = lines.map(
      (line, index) => {
        let score = 0;

        if (/^[A-Z][A-Za-z.' -]+$/.test(line)) {
          score += 2;
        }

        if (
          line.split(" ").length >= 2 &&
          line.split(" ").length <= 4
        ) {
          score += 2;
        }

        if (!/@|\d|www/.test(line)) score += 2;
        if (index <= 4) score += 1;
        if (jobKeywords.test(line)) score -= 2;
        if (companyKeywords.test(line)) score -= 1;

        return { text: line, score };
      }
    );

    const bestName = nameCandidates.sort(
      (a, b) => b.score - a.score
    )[0];

    if (
      bestName?.score > 3 &&
      bestName.text !== result.company
    ) {
      result.name = bestName.text;
    }

    // Designation
    const designationCandidates = lines.map(
      (line, index) => {
        let score = 0;

        if (jobKeywords.test(line)) score += 3;
        if (/^[A-Z]/.test(line)) score += 1;
        if (line.split(" ").length < 6) score += 1;
        if (index < 6) score += 1;
        if (/@|www|,|\.com/.test(line)) score -= 1;

        return { text: line, score };
      }
    );

    const bestDesignation = designationCandidates.sort(
      (a, b) => b.score - a.score
    )[0];

    if (bestDesignation?.score > 3) {
      result.designation = bestDesignation.text;
    }

    // Address
    const addressKeywords =
      /(street|road|st\.|rd\.|ave|avenue|sector|block|area|society|city|district|village|plot|no\.|building|bldg|floor|lane|cross|main|pin|zip|pincode|india|gujarat|maharashtra|delhi|bangalore|bengaluru|hyderabad|pune|chennai|kolkata|noida|gurgaon|jaipur|ahmedabad|surat|vadodara|mumbai|thane|coimbatore|kochi|trivandrum|indore|bhopal|patna|ranchi|nagpur|lucknow|kanpur|chandigarh|mysore|vizag|goa|odisha|uttar\s*pradesh|madhya\s*pradesh|west\s*bengal|tamil\s*nadu|karnataka|kerala|andhra\s*pradesh|telangana|address|landmark|behind|near|beside|opposite|post|po\s*box|zip\s*code|state|country|flat|apt|apartment|tower|complex|colony|enclave|vihar|nagar)/i;

    const addrStart = lines.findIndex(line => {
      if (/M\.?No\.?/i.test(line)) return false;
      if (/(@|www|mob|phone|tel|mail)/i.test(line)) {
        return false;
      }

      return addressKeywords.test(line);
    });

    if (addrStart !== -1) {
      const addrLines: string[] = [];

      for (let i = addrStart; i < lines.length; i++) {
        if (/(@|www|mob|phone|tel|mail)/i.test(lines[i])) {
          break;
        }

        addrLines.push(lines[i]);
      }

      result.address = addrLines
        .join(", ")
        .replace(/\s{2,}/g, " ")
        .replace(/[,;]+$/g, "")
        .trim();
    } else {
      const tail = lines
        .slice(-5)
        .filter(
          line => !/@|www|mob|phone|tel/.test(line)
        );

      if (tail.length >= 2) {
        result.address = tail
          .join(", ")
          .replace(/\s{2,}/g, " ")
          .replace(/[,;]+$/g, "")
          .trim();
      }
    }

    const descriptionLine = lines.find(line =>
      /^(about(?:\s+us)?|description|services?|overview|what\s+we\s+do)\s*[:\-]\s*\S+/i.test(
        line
      )
    );
    if (descriptionLine) {
      result.description = descriptionLine
        .replace(
          /^(about(?:\s+us)?|description|services?|overview|what\s+we\s+do)\s*[:\-]\s*/i,
          ""
        )
        .trim();
    }

    // Cleanup
    for (const key of Object.keys(result)) {
      if (typeof result[key] === "string") {
        result[key] = result[key]
          .replace(/\s{2,}/g, " ")
          .replace(/[,;]+$/, "")
          .trim();
      }
    }

    setValue(
      nonEmptyOcrValues(
        bindOcrValuesToControls(result, controls)
      )
    );

    return result;
  };

  // --------------------------------------------------
  // REDUCTO UPLOAD
  // --------------------------------------------------

  const uploadReductoFile = async (fileUri: string) => {
    if (!REDUCTO_API_KEY) {
      throw new Error(
        "Reducto API key is not configured. Use a backend proxy instead of exposing the key in the mobile app."
      );
    }

    const cleanUri = fileUri.split("?")[0];
    const extension = cleanUri.split(".").pop()?.toLowerCase();

    const isPdf = extension === "pdf";
    const mimeType = isPdf
      ? "application/pdf"
      : "image/jpeg";

    const fileName = `invoice-${Date.now()}.${isPdf ? "pdf" : "jpg"}`;

    const formData = new FormData();

    formData.append("file", {
      uri: fileUri,
      type: mimeType,
      name: fileName,
    } as any);

    const response = await fetch(
      `${REDUCTO_URL}/upload`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${REDUCTO_API_KEY}`,
          Accept: "application/json",
        },
        body: formData,
      }
    );

    const text = await response.text();

    console.log(
      "REDUCTO UPLOAD STATUS:",
      response.status
    );

    if (!response.ok) {
      throw new Error(
        `Reducto upload error ${response.status}: ${text}`
      );
    }

    const data = JSON.parse(text);

    if (!data.file_id) {
      throw new Error(
        "Reducto upload response does not contain file_id"
      );
    }

    return data.file_id as string;
  };

  // --------------------------------------------------
  // REDUCTO EXTRACT
  // --------------------------------------------------

  const extractReductoInvoice = async (
    fileId: string
  ) => {
    if (!REDUCTO_API_KEY) {
      throw new Error(
        "Reducto API key is not configured."
      );
    }

    const response = await fetch(
      `${REDUCTO_URL}/extract`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${REDUCTO_API_KEY}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          input: fileId,
          instructions: {
            schema: {
              type: "object",
            },
          },
          settings: {
            include_images: true,
            optimize_for_latency: true,
            citations: {
              enabled: true,
              numerical_confidence: false,
            },
          },
        }),
      }
    );

    const text = await response.text();

    console.log(
      "REDUCTO EXTRACT STATUS:",
      response.status
    );

    if (!response.ok) {
      throw new Error(
        `Reducto extract error ${response.status}: ${text}`
      );
    }

    return JSON.parse(text);
  };

  // --------------------------------------------------
  // PROCESS REDUCTO
  // --------------------------------------------------

  const processReductoInvoice = async (
    fileUri: string
  ) => {
    const fileId = await uploadReductoFile(fileUri);
    return extractReductoInvoice(fileId);
  };

  // --------------------------------------------------
  // IMAGE URI EFFECT
  // --------------------------------------------------

  useEffect(() => {
    const recognizeImage = async () => {
      if (!imageUri) return;

      // Invoice Reader uses Reducto OCR.
      if (isFromInvoiceReader) return;

      setLoading(true);

      try {
        const result = await TextRecognition.recognize(
          imageUri
        );

        const joined = result.blocks
          .map(block => block.text)
          .join("\n");

        parseCard(joined);
      } catch (error) {
        console.log(
          "Business Card OCR Error:",
          error
        );
      } finally {
        setLoading(false);
      }
    };

    recognizeImage();
  }, [imageUri, isFromInvoiceReader]);

  // --------------------------------------------------
  // HANDLE SCAN
  // --------------------------------------------------

  const handleScan = async () => {
    setInvoiceData(null);
    setValue(null);
    setBase64('');
    setImageUri(null);

    try {
      setScanLoader(true);

      const scanResult = await launchScannerAsync({
        quality: 0.8,
        includeExif: true,
        includeBase64: true,
        includeLocationExif: false,
      });

      if (scanResult?.didCancel) {
        return;
      }

      if (scanResult?.error) {
        Alert.alert(
          "Error",
          scanResult?.errorMessage || "Scan failed"
        );

        return;
      }

      if (scanResult?.images?.length > 0) {
        const processed = scanResult.images.map(
          (img: any) => ({
            ...img,
            base64: img.base64 || null,
          })
        );

        const scannedImageUri = processed[0]?.uri;

        if (!scannedImageUri) {
          throw new Error(
            "Scanned image URI not found"
          );
        }

        setCacheBuster(Date.now());

        if (isFromInvoiceReader) {
          // ------------------------------------------
          // INVOICE READER - REDUCTO OCR
          // ------------------------------------------

          const extractedData =
            await processReductoInvoice(
              scannedImageUri
            );

          // Preserve original OCR JSON.
          setInvoiceData(extractedData);

          // Display scanned image.
          setImageUri(scannedImageUri);
          let imageValue = "";

          if (Platform.OS === "android") {
            const base64Data = await RNFS.readFile(
              scannedImageUri,
              "base64"
            );

            imageValue =
              `${item?.field}.jpeg;data:image/jpeg;base64,${base64Data}`;
            setBase64(imageValue);
            setValue({ [item?.field]: imageValue });
          } else {
            imageValue =
              `${item?.field}.jpeg;data:image/jpeg;base64,${processed[0]?.base64}`;
            setBase64(imageValue);
            setValue({ [item?.field]: imageValue });
          }

          setImageUri(scannedImageUri);
          // Map all available OCR values.
          let mappedResult = nonEmptyOcrValues(
            bindOcrValuesToControls(
              mapReductoDataToForm(extractedData),
              controls
            )
          );
          const hasMappedValues = Object.entries(mappedResult).some(
            ([key, value]) =>
              key !== "cardtext" &&
              typeof value === "string" &&
              value.trim() !== "" &&
              value !== "-"
          );

          if (hasMappedValues) {

            mappedResult = {
              ...mappedResult,
              [item.field]: imageValue,
            };

            setValue(mappedResult);
            console.log(
              "Mapped OCR Values:+++++++++++++++++++++",
              mappedResult
            );
          } else {
            setValue({ [item.field]: imageValue });
            Alert.alert(
              "No details found",
              "The scan did not return recognizable contact details. Please try a clearer image."
            );
          }
        }
        else {
          // ------------------------------------------
          // NORMAL BUSINESS CARD SCANNER
          // ------------------------------------------

          if (Platform.OS === "android") {
            const base64Data = await RNFS.readFile(
              scannedImageUri,
              "base64"
            );

            const imageValue =
              `${item?.field}.jpeg;data:image/jpeg;base64,${base64Data}`;
            setBase64(imageValue);
            setValue({ [item?.field]: imageValue });
          } else {
            const imageValue =
              `${item?.field}.jpeg;data:image/jpeg;base64,${processed[0]?.base64}`;
            setBase64(imageValue);
            setValue({ [item?.field]: imageValue });
          }

          setImageUri(scannedImageUri);
        }
      }
    } catch (error: any) {
      console.error(
        "INVOICE SCAN ERROR:",
        error
      );

      Alert.alert(
        "Error",
        error?.message || "Something went wrong"
      );
    } finally {
      setScanLoader(false);
      setShowPicker(false);
    }
  };

  // --------------------------------------------------
  // CLOSE FULLSCREEN
  // --------------------------------------------------

  const closeImageModal = () => {
    resetZoom();
    setModalVisible(false);
  };

  // --------------------------------------------------
  // JSX
  // --------------------------------------------------

  return (
    <View>

         {/* EXISTING FILE PREVIEW */}
    <ExistingFilePreview
      baseLink={baseLink}
      infoData={infoData}
      item={item}
    />

      <Text style={styles.title}>
        {item?.fieldtitle}
      </Text>

      <View style={styles.cardContainer}>
        <View
          style={[
            styles.card,
            {
              borderColor: ERP_COLOR_CODE.ERP_APP_COLOR,
            },
          ]}
        >
          {loading ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator
                size="large"
                color={ERP_COLOR_CODE.ERP_APP_COLOR}
              />
            </View>
          ) : (
            <>
              <TouchableOpacity
                onPress={() => {
                  if (imageUri) {
                    setModalVisible(true);
                    return;
                  }

                  setShowPicker(true);
                }}
              >
                <Image
                  source={{
                    uri: imageUri
                      ? imageUri
                      : getImageUri("small"),
                  }}
                  style={styles.image}
                  resizeMode="contain"
                />
              </TouchableOpacity>

              {!imageUri && (
                <TouchableOpacity
                  onPress={() => setShowPicker(true)}
                >
                  <View
                    style={[
                      styles.overlay,
                      {
                        backgroundColor: "#f8f9ff",
                      },
                    ]}
                  >
                    <MaterialIcons
                      name="document-scanner"
                      size={28}
                      color="gray"
                    />

                    <Text style={styles.overlayText}>
                      Scan attachment
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* <TouchableOpacity
            onPress={() => setShowPicker(true)}
            style={[
              styles.editIcon,
              {
                backgroundColor: "gray",
              },
            ]}
          >
            <MaterialIcons
              name="edit"
              size={16}
              color="#fff"
            />
          </TouchableOpacity> */}

          <View
            style={[
              styles.shareIcon,
              {
                backgroundColor: "gray",
              },
            ]}
          >
            <TouchableOpacity
              onPress={() => {
                downloadAndShare(
                  getImageUri("large"),
                  "image/jpeg"
                );
              }}
            >
              <MaterialIcons
                name="share"
                size={16}
                color="#fff"
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* REDUCTO OCR JSON */}
      {/* {invoiceData && isFromInvoiceReader && (
        <View style={{ flex: 1 }}>
          <DynamicJsonView
            title="OCR Json"
            data={invoiceData}
          />
        </View>
      )} */}

      {/* PICKER MODAL */}
      <Modal
        supportedOrientations={[
          "portrait",
          "landscape",
        ]}
        visible={showPicker}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!scanLoader) {
            setShowPicker(false);
          }
        }}
      >
        <TouchableWithoutFeedback
          onPress={() => {
            if (!scanLoader) {
              setShowPicker(false);
            }
          }}
        >
          <View style={styles.modalOverlay} />
        </TouchableWithoutFeedback>

        <View style={styles.bottomSheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>
              {scanLoader
                ? "Scanning...."
                : isFromInvoiceReader
                  ? "Upload attachment"
                  : t("title.title10")}
            </Text>

            {!scanLoader && (
              <TouchableOpacity
                onPress={() => setShowPicker(false)}
                style={styles.closeIcon}
              >
                <MaterialIcons
                  name="close"
                  size={22}
                  color="#333"
                />
              </TouchableOpacity>
            )}
          </View>

          {scanLoader ? (
            <ActivityIndicator
              size="large"
              color="black"
            />
          ) : (
            <View style={styles.optionRow}>
            
               <TouchableOpacity
                style={styles.optionCard}
                onPress={handleScan}
              >
                <MaterialIcons
                  name="document-scanner"
                  size={40}
                  color={
                    theme === "dark"
                      ? "white"
                      : "gray"
                  }
                />

                <Text style={styles.optionText}>
                  Doc scan
                </Text>
              </TouchableOpacity>
           
             

              {!isFromInvoiceReader && (
                <>
                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={pickFromCamera}
                  >
                    <MaterialIcons
                      name="photo-camera"
                      size={40}
                      color={
                        theme === "dark"
                          ? "white"
                          : "gray"
                      }
                    />

                    <Text style={styles.optionText}>
                      {t("title.title11")}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={pickFromGallery}
                  >
                    <MaterialIcons
                      name="photo-library"
                      size={40}
                      color={
                        theme === "dark"
                          ? "white"
                          : "gray"
                      }
                    />

                    <Text style={styles.optionText}>
                      {t("title.title12")}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </View>
      </Modal>

      {/* FULLSCREEN IMAGE MODAL */}
      {modalVisible && (
        <Modal
          supportedOrientations={[
            "portrait",
            "landscape",
          ]}
          animationType="slide"
          transparent
          visible={modalVisible}
          onRequestClose={closeImageModal}
        >
          <View
            style={[
              styles.fullscreenModalOverlay,
              (isIpad || isLandscape) && {
                alignContent: "center",
                alignItems: "center",
              },
            ]}
          >
            <View
              style={[
                styles.fullscreenModalContent,
                {
                  width:
                    isIpad || isLandscape
                      ? "50%"
                      : "100%",
                },
              ]}
            >
              <TouchableOpacity
                style={styles.closeBtnShare}
                onPress={() => {
                  downloadAndShare(
                    getImageUri("large"),
                    "image/jpeg"
                  );
                }}
              >
                <MaterialIcons
                  name="share"
                  size={30}
                  color={
                    theme === "dark"
                      ? "white"
                      : ERP_COLOR_CODE.ERP_WHITE
                  }
                />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.closeBtn}
                onPress={closeImageModal}
              >
                <MaterialIcons
                  name="close"
                  size={30}
                  color={
                    theme === "dark"
                      ? "white"
                      : ERP_COLOR_CODE.ERP_WHITE
                  }
                />
              </TouchableOpacity>

              {loadingLarge && (
                <ActivityIndicator
                  style={StyleSheet.absoluteFill}
                  size="large"
                  color={ERP_COLOR_CODE.ERP_WHITE}
                />
              )}

              <Animated.View
                style={{
                  width: "100%",
                  height: "100%",
                  transform: [
                    { scale },
                    { translateX },
                    { translateY },
                  ],
                }}
                {...panResponder.panHandlers}
              >
                <Image
                  source={{
                    uri: getImageUri("large"),
                  }}
                  style={styles.fullscreenImage}
                  resizeMode="contain"
                  onLoadStart={() =>
                    setLoadingLarge(true)
                  }
                  onLoadEnd={() =>
                    setLoadingLarge(false)
                  }
                />
              </Animated.View>

              <View style={styles.zoomControls}>
                <TouchableOpacity
                  style={styles.zoomBtn}
                  onPress={zoomIn}
                >
                  <MaterialIcons
                    name="zoom-in"
                    size={28}
                    color="#000"
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.zoomBtn}
                  onPress={zoomOut}
                >
                  <MaterialIcons
                    name="zoom-out"
                    size={28}
                    color="#000"
                  />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

// --------------------------------------------------
// STYLES
// --------------------------------------------------

const styles = StyleSheet.create({
  cardContainer: {
    marginVertical: 10,
  },

  fullscreenModalContent: {
    flex: 1,
    width: "100%",
    justifyContent: "center",
    alignItems: "center",
  },

  closeBtnShare: {
    position: "absolute",
    top: 80,
    right: 80,
    zIndex: 20,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },

  fullscreenImage: {
    width: "100%",
    height: "100%",
  },

  fullscreenModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    justifyContent: "center",
    alignItems: "center",
  },

  zoomBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: ERP_COLOR_CODE.ERP_WHITE,
    justifyContent: "center",
    alignItems: "center",
  },

  card: {
    width: "100%",
    height: 180,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#f8f9ff",
    borderWidth: 2,
    borderStyle: "dashed",
  },

  zoomControls: {
    position: "absolute",
    bottom: 40,
    flexDirection: "row",
    gap: 16,
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 30,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 8,
  },

  image: {
    width: "100%",
    height: "100%",
  },

  overlay: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    paddingVertical: 10,
    backgroundColor: "#fff",
    alignItems: "center",
  },

  overlayText: {
    color: "gray",
    fontSize: 13,
    marginTop: 4,
  },

  shareIcon: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 6,
    elevation: 3,
  },

  editIcon: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 6,
    elevation: 3,
  },

  loaderContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  title: {
    fontSize: 16,
    fontWeight: "bold",
    marginTop: 2,
  },

  imageThumb: {
    borderWidth: 1,
    borderColor: "#ccc",
    width: "100%",
    height: 180,
    borderRadius: 12,
    alignSelf: "center",
    marginVertical: 2,
  },

  editIconContainer: {
    position: "absolute",
    right: -10,
    top: "4%",
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 6,
    borderWidth: 1,
    borderColor: "#ccc",
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "#00000099",
  },

  bottomSheet: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 10,
    alignItems: "center",
  },

  sheetHeader: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },

  sheetTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#222",
  },

  closeIcon: {
    padding: 6,
    borderRadius: 30,
    backgroundColor: "#f2f2f2",
  },

  optionRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-around",
  },

  optionCard: {
    width: "30%",
    height: 110,
    backgroundColor: "#f8f9fa",
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },

  optionText: {
    marginTop: 10,
    color: "#333",
  },

  closeBtn: {
    position: "absolute",
    top: 80,
    right: 20,
    zIndex: 20,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
});

export default DevDrivinglicenceView;
