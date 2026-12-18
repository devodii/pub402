export const STELLAR_SECRET_ENV = "PUB402_STELLAR_SECRET";

export const allowPrivateHosts = (): boolean => process.env["PUB402_ALLOW_PRIVATE_HOSTS"] === "1";
