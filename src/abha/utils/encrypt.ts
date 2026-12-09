import forge from 'node-forge';

export const encryptData = (
  value: string,
  publicKeyBase64: string,
) => {
  const pem = `-----BEGIN PUBLIC KEY-----\n${publicKeyBase64}\n-----END PUBLIC KEY-----`;
  const publicKey = forge.pki.publicKeyFromPem(pem);
  const encrypted = publicKey.encrypt(
    value,
    'RSA-OAEP',
    {
      md: forge.md.sha1.create(),
      mgf1: {
        md: forge.md.sha1.create(),
      },
    },
  );

  return forge.util.encode64(encrypted);
};