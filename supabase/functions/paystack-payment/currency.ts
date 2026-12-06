// Never silently initialize a Doctors Onlining consultation in another currency.
export function consultationCurrency(_mode?: string, _requestedCurrency?: unknown): "ZAR" {
  return "ZAR";
}