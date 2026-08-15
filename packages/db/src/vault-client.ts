import { serviceClient } from './internal/service-client';

/**
 * The one sanctioned surface for reading/writing secrets in Supabase Vault.
 *
 * Every `secret_ref` column across the schema (`channels`, `calendar_connections`,
 * `provider_configs`, `webhook_endpoints`) stores a `vault.secrets.id`, never a
 * raw credential — see migration 0018. The underlying `app.vault_*` RPCs are
 * `security definer` and revoked from `authenticated`/`anon`, so this client
 * (which always calls through the service-role client) is the only code path
 * that can ever decrypt a stored secret. A webhook handler or worker job
 * resolving credentials should call `VaultClient.read`, never query
 * `vault.decrypted_secrets` directly.
 */
export const VaultClient = {
  /**
   * Stores a secret and returns its vault id. Pass `existingId` when rotating
   * a credential so the same vault entry is overwritten rather than a new one
   * created — one vault row per channel/config across its credential history.
   */
  async store(secret: string, name: string, existingId?: string): Promise<string> {
    const { data, error } = await serviceClient().rpc('vault_store_secret', {
      p_secret: secret,
      p_name: name,
      ...(existingId ? { p_existing_id: existingId } : {}),
    });

    if (error || !data) {
      throw new Error(`Failed to store secret in vault: ${error?.message ?? 'no id returned'}`);
    }

    return data;
  },

  async read(id: string): Promise<string | null> {
    const { data, error } = await serviceClient().rpc('vault_read_secret', { p_id: id });
    if (error) {
      throw new Error(`Failed to read secret from vault: ${error.message}`);
    }
    return data;
  },

  async delete(id: string): Promise<void> {
    const { error } = await serviceClient().rpc('vault_delete_secret', { p_id: id });
    if (error) {
      throw new Error(`Failed to delete secret from vault: ${error.message}`);
    }
  },
};
