//! Friends (SPEC §5a): where shared progress lives and which GitHub App signs people in.

/// Client ID of the NaukaPWR GitHub App. Not a secret: the device flow needs no client secret.
pub const GITHUB_CLIENT_ID: &str = "Iv23lifuwtoI1nMbJgfJ";

/// A group shares one progress repository. One group for now; the model allows more later.
pub struct Group {
    pub owner: &'static str,
    pub repo: &'static str,
}

pub const GROUPS: &[Group] = &[Group { owner: "NaukaPWR", repo: "giganauka-postepy" }];

pub fn default_group() -> &'static Group {
    &GROUPS[0]
}

/// Pack catalog (M7): `index.json` in the repo, `.gnpack` files as Release assets.
pub const CATALOG: Group = Group { owner: "NaukaPWR", repo: "giganauka-paczki" };

/// Keychain entry for the user's GitHub tokens (release builds; dev builds use tokens-dev.json).
#[cfg_attr(debug_assertions, allow(dead_code))]
pub const KEYRING_SERVICE: &str = "giganauka3000";
#[cfg_attr(debug_assertions, allow(dead_code))]
pub const KEYRING_ACCOUNT: &str = "github";
