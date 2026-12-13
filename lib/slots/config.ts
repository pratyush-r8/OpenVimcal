// Server-side settings for whoever runs this app. All optional except where noted in the README.
//   SLOTS_OWNER_NAME  your name, shown on the booking page ("Book a time with ...")
//   SLOTS_USER        username for the /slots password prompt (default "owner")
//   SLOTS_PASSWORD    password for /slots (required in production)
export const OWNER_NAME = (process.env.SLOTS_OWNER_NAME || "Me").trim();
export const OWNER_FIRST = OWNER_NAME.split(/\s+/)[0] || "Me";
/** Default event title. {name} becomes the guest's name. */
export const DEFAULT_TITLE = `${OWNER_FIRST} <> {name}`;
