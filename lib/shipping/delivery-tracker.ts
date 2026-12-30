// Server-side adapter. Credentials must never use NEXT_PUBLIC_ variables.
export type TrackingEvidence = {
  trackingNumber: string;
  lastEvent: { status: { code: string }; time: string | null } | null;
};

export function normalizeWaybill(value: string) {
  return value.replace(/[-\s]/g, "");
}

export function verifiedDeliveryTime(
  evidence: TrackingEvidence | null,
  expectedNumber: string,
  shippedAt: string | null,
  now = Date.now()
): string | null {
  if (evidence?.lastEvent?.status.code !== "DELIVERED") return null;
  return verifiedTrackingTime(evidence, expectedNumber, shippedAt, now);
}

export function verifiedPickupTime(
  evidence: TrackingEvidence | null, expectedNumber: string, shippedAt: string | null, now = Date.now()
): string | null {
  const status = evidence?.lastEvent?.status.code;
  if (status !== "IN_TRANSIT" && status !== "OUT_FOR_DELIVERY") return null;
  return verifiedTrackingTime(evidence, expectedNumber, shippedAt, now);
}

function verifiedTrackingTime(
  evidence: TrackingEvidence | null, expectedNumber: string, shippedAt: string | null, now: number
): string | null {
  if (!evidence?.lastEvent?.time || !expectedNumber || !shippedAt) return null;
  if (normalizeWaybill(evidence.trackingNumber) !== normalizeWaybill(expectedNumber)) return null;
  const eventTime = Date.parse(evidence.lastEvent.time);
  const shipped = Date.parse(shippedAt);
  if (!Number.isFinite(eventTime) || !Number.isFinite(shipped) || eventTime < shipped || eventTime > now) return null;
  return new Date(eventTime).toISOString();
}

export class DeliveryTracker {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly request: typeof fetch = fetch
  ) {
    if (!clientId || !clientSecret) throw new Error("Delivery tracking credentials are not configured");
  }

  private async query<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const response = await this.request("https://apis.tracker.delivery/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `TRACKQL-API-KEY ${this.clientId}:${this.clientSecret}`
      },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Delivery tracking HTTP ${response.status}`);
    const result = await response.json() as { data?: T; errors?: unknown[] };
    if (result.errors?.length || !result.data) throw new Error("Delivery tracking query failed");
    return result.data;
  }

  async track(carrierId: string, trackingNumber: string): Promise<TrackingEvidence | null> {
    const number = normalizeWaybill(trackingNumber);
    if (!carrierId || !/^[A-Za-z0-9]{6,40}$/.test(number)) throw new Error("Invalid tracking identity");
    const result = await this.query<{ track: TrackingEvidence | null }>(
      `query Tracking($carrierId: ID!, $trackingNumber: String!) {
        track(carrierId: $carrierId, trackingNumber: $trackingNumber) {
          trackingNumber lastEvent { status { code } time }
        }
      }`,
      { carrierId, trackingNumber: number }
    );
    return result.track;
  }

  async register(carrierId: string, trackingNumber: string, callbackUrl: string, expirationTime: string) {
    const number = normalizeWaybill(trackingNumber);
    if (!carrierId || !/^[A-Za-z0-9]{6,40}$/.test(number)) throw new Error("Invalid tracking identity");
    if (new URL(callbackUrl).protocol !== "https:") throw new Error("HTTPS callback required");
    if (!Number.isFinite(Date.parse(expirationTime))) throw new Error("Invalid expiration");
    const result = await this.query<{ registerTrackWebhook: boolean }>(
      `mutation Register($input: RegisterTrackWebhookInput!) { registerTrackWebhook(input: $input) }`,
      { input: { carrierId, trackingNumber: number, callbackUrl, expirationTime } }
    );
    if (result.registerTrackWebhook !== true) throw new Error("Tracking registration rejected");
  }
}
