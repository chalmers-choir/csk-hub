type Environment = Record<string, string | undefined>

/** Names used before the shared application contract, by the name that replaced them. */
const formerNames = {
  DATABASE_URL: "POSTGRES_URL",
  DATABASE_URL_PROD: "POSTGRES_URL_PROD",
  APP_ORIGIN: "BETTER_AUTH_URL",
  SMTP_USERNAME: "SMTP_USER"
}

/**
 * The environment with settings under their current names. A former name counts only while the
 * current one is empty. Remove this once every deployed stack uses the current names.
 */
export function withFormerNames(source: Environment = process.env): Environment {
  const environment = { ...source }
  for (const [name, former] of Object.entries(formerNames)) environment[name] ||= environment[former]
  return environment
}
