import { HTTPFacilitatorClient, type FacilitatorClient } from "@x402/core/server";

export type Facilitator = FacilitatorClient;

export interface HttpFacilitatorConfig {
  readonly url: string;
  readonly apiKey?: string | undefined;
}

export function createHttpFacilitator({ url, apiKey }: HttpFacilitatorConfig): Facilitator {
  if (!apiKey) return new HTTPFacilitatorClient({ url });
  const headers = { Authorization: `Bearer ${apiKey}` };
  return new HTTPFacilitatorClient({
    url,
    createAuthHeaders: async () => ({ verify: headers, settle: headers, supported: headers }),
  });
}
