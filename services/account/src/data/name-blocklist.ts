// Character-name blocklist (data, not logic). Matching is case-insensitive.
// - words: rejected when any whole word of the name equals one of these.
// - substrings: rejected when the name with spaces removed contains one of these anywhere.
//   Only unambiguous stems go here; short words go in `words` to avoid false positives
//   ("Sigmund" contains "gm", "Grape" contains "rape").
export const NAME_BLOCKLIST = {
  words: [
    // staff impersonation
    "gm", "cm", "god", "gamemaster", "admin", "administrator", "moderator", "mod", "tutor", "support", "staff",
    "owner", "developer", "system", "server", "official", "senior", "community", "manager", "account",
    // brands
    "cipsoft", "tibia", "tibiaweb", "tibiacamp", "otclient", "opentibia",
    // offensive
    "rape", "rapist", "nazi", "sex", "porn", "cock", "dick", "penis", "vagina", "pussy", "slut", "whore", "bitch",
    "fag", "faggot", "retard", "nigger", "nigga",
  ],
  substrings: ["cipsoft", "tibiaweb", "tibiacamp", "gamemaster", "administrator", "fuck", "shit", "cunt", "nigg", "hitler", "faggot", "whore"],
} as const;

// "Dev" is not blocked: the dev seed (002) uses "Dev One"/"Dev Two" and it is an ordinary name.
