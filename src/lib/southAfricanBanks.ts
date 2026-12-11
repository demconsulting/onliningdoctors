// Universal EFT branch codes, not Paystack bank/provider codes.
// References: https://codeza.co.za/bank-codes and https://sagovinfo.co.za/universal-branch-codes-south-africa/
export const SOUTH_AFRICAN_BANKS = [
  { name: "Absa", branchCode: "632005", aliases: ["absa bank"] },
  { name: "African Bank", branchCode: "430000", aliases: [] },
  { name: "Bank Zero", branchCode: "888000", aliases: [] },
  { name: "Bidvest Bank", branchCode: "462005", aliases: [] },
  { name: "Capitec Bank", branchCode: "470010", aliases: ["capitec"] },
  { name: "Discovery Bank", branchCode: "679000", aliases: ["discovery"] },
  { name: "FNB", branchCode: "250655", aliases: ["first national bank", "first national bank south africa", "fnb bank"] },
  { name: "Investec", branchCode: "580105", aliases: ["investec bank"] },
  { name: "Nedbank", branchCode: "198765", aliases: ["nedbank limited"] },
  { name: "OM Bank", branchCode: "352000", aliases: ["old mutual bank"] },
  { name: "Postbank", branchCode: "460005", aliases: ["south african postbank"] },
  { name: "Standard Bank", branchCode: "051001", aliases: ["standard bank of south africa", "standard bank south africa"] },
  { name: "TymeBank", branchCode: "678910", aliases: ["tyme bank", "gotyme bank", "gotyme"] },
] as const;

const key = (name: string | null | undefined) => (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function getSouthAfricanBank(name: string | null | undefined) {
  const normalized = key(name);
  return SOUTH_AFRICAN_BANKS.find(bank => key(bank.name) === normalized || bank.aliases.some(alias => key(alias) === normalized));
}
export const universalBranchCode = (name: string | null | undefined) => getSouthAfricanBank(name)?.branchCode || "";
export const comparableBankName = (name: string | null | undefined) => key(getSouthAfricanBank(name)?.name || name);
export function existingPaystackBankCode(selectedBank: string, savedBank: string | null | undefined, savedCode: string | null | undefined) {
  return comparableBankName(selectedBank) === comparableBankName(savedBank) ? savedCode || undefined : undefined;
}

export function copyDoctorBank(doctor: { bank_name?: string | null; account_name?: string | null; account_number?: string | null }) {
  return {
    bank_name: getSouthAfricanBank(doctor.bank_name)?.name || doctor.bank_name || "",
    account_name: doctor.account_name || "",
    account_number: doctor.account_number || "",
  };
}