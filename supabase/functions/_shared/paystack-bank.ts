export const PAYSTACK_BASE = "https://api.paystack.co";

const BANK_ALIASES: Record<string, string[]> = {
  fnb: ["firstnationalbank"],
  firstnationalbank: ["fnb"],
  absa: ["absabank"],
  absabank: ["absa"],
  std: ["standardbank"],
  standard: ["standardbank"],
  sbsa: ["standardbank"],
  standardbank: ["std", "sbsa"],
  nedbank: ["nedbanklimited"],
  capitec: ["capitecbank"],
  capitecbank: ["capitec"],
  tyme: ["tymebank"],
  tymebank: ["tyme"],
  investec: ["investecbank"],
  discovery: ["discoverybank"],
  discoverybank: ["discovery"],
  africanbank: ["africanbanklimited"],
  bidvest: ["bidvestbank"],
  sasfin: ["sasfinbank"],
};

export function normalizeBankName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function bankNameCandidates(value: string): string[] {
  const normalized = normalizeBankName(value);
  return [normalized, ...(BANK_ALIASES[normalized] || [])];
}

export interface PaystackBankResolution {
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
}

async function paystackJson(response: Response): Promise<any> {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.status) {
    throw new Error(payload?.message || `Paystack request failed (${response.status})`);
  }
  return payload;
}

export async function resolvePaystackBankAccount(
  secret: string,
  input: { bankName: string; accountNumber: string; bankCode?: string | null },
): Promise<PaystackBankResolution> {
  const banksResponse = await fetch(`${PAYSTACK_BASE}/bank?country=south%20africa&perPage=200`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const banksPayload = await paystackJson(banksResponse);
  const banks = banksPayload.data as Array<{ name: string; code: string }>;
  const candidates = bankNameCandidates(input.bankName);
  const match = input.bankCode
    ? banks.find((bank) => bank.code === input.bankCode)
    : banks.find((bank) => candidates.includes(normalizeBankName(bank.name)))
      || banks.find((bank) => {
        const normalized = normalizeBankName(bank.name);
        return candidates.some((candidate) => normalized.includes(candidate) || candidate.includes(normalized));
      });

  if (!match) {
    throw new Error(input.bankCode
      ? `Paystack does not recognise bank code "${input.bankCode}".`
      : `Could not match "${input.bankName}" to a Paystack bank. Choose a supported South African bank.`);
  }

  const accountNumber = input.accountNumber.replace(/\s/g, "");
  if (!/^\d{5,20}$/.test(accountNumber)) {
    throw new Error("Enter a valid bank account number using 5 to 20 digits.");
  }

  const resolveResponse = await fetch(
    `${PAYSTACK_BASE}/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(match.code)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  const resolved = await paystackJson(resolveResponse);
  const accountName = typeof resolved.data?.account_name === "string" ? resolved.data.account_name.trim() : "";
  if (!accountName) throw new Error("Paystack did not return an account holder name for this account.");

  return {
    bankCode: match.code,
    bankName: match.name,
    accountNumber,
    accountName,
  };
}

export async function createOrUpdatePaystackSubaccount(
  secret: string,
  input: {
    existingCode?: string | null;
    businessName: string;
    bankName: string;
    accountNumber: string;
    bankCode?: string | null;
    email?: string | null;
    contactName?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  const resolved = await resolvePaystackBankAccount(secret, input);
  const updating = !!input.existingCode;
  const response = await fetch(updating ? `${PAYSTACK_BASE}/subaccount/${encodeURIComponent(input.existingCode!)}` : `${PAYSTACK_BASE}/subaccount`, {
    method: updating ? "PUT" : "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      business_name: input.businessName,
      settlement_bank: resolved.bankCode,
      account_number: resolved.accountNumber,
      percentage_charge: 0,
      ...(updating ? {} : {
        primary_contact_email: input.email || undefined,
        primary_contact_name: input.contactName || undefined,
        metadata: input.metadata,
      }),
    }),
  });
  const payload = await paystackJson(response);
  const code = (payload.data?.subaccount_code || input.existingCode) as string | undefined;
  if (!code?.startsWith("ACCT_")) throw new Error("Paystack did not return a valid subaccount code.");
  return { subaccountCode: code, resolved, updated: updating };
}
