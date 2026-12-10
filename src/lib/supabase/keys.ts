/**
 * The live project's public sign-in key, as Supabase serves it openly at /auth/v1/.well-known/jwks.json (not a secret).
 * Handed to getClaims so the server never fetches it: Supabase's client keeps a fetched copy only 10 minutes per
 * server, so on this quiet app one page in six paid about 300 ms for it (Vercel, 7–10 Dec 2026). A token signed with any
 * other key (the practice database, or a key rotated in Supabase) is checked by fetching the list, as before.
 */
export const SIGNING_KEYS = {
  keys: [
    {
      alg: 'ES256',
      crv: 'P-256',
      ext: true,
      key_ops: ['verify'],
      kid: '3754cc35-c998-4f7c-bdd0-3a49f35f63f4',
      kty: 'EC',
      use: 'sig',
      x: 'sO5rMHdF1GU7-XDNjcmr9y3xYPFwWpLLob18UGXGdGA',
      y: 'XV-IDR_Hza8IDiRkz_INByZL0TLEXQY0AAmcU03o2Sc',
    },
  ],
};
