// Fundraising and running-cost model per month. Pure functions: the Impact page and tools/fundraising_report.mjs use
// the same code, with the inputs in app/config/fundraising.json.

const KEYS = ["donor_rate", "gifts_per_donor", "avg_gift", "tip_share", "tip_percent", "fee_fixed", "fee_percent", "avg_item_amount",
  "minutes_per_check", "hourly_wage", "median_gap", "requests_per_user", "free_requests_per_day", "paid_hosting_month"];

export function inputsFor(config, scenario, overrides = {}) {
  if (!config?.inputs) throw new Error("fundraising config has no inputs");
  const v = {};
  for (const k of KEYS) {
    const def = config.inputs[k];
    if (!def || !(scenario in def)) throw new Error(`fundraising input ${k} has no ${scenario} value`);
    v[k] = k in overrides ? Number(overrides[k]) : Number(def[scenario]);
    if (!Number.isFinite(v[k]) || v[k] < 0) throw new Error(`fundraising input ${k} must be a number of 0 or more`);
  }
  for (const k of ["donor_rate", "tip_share", "tip_percent", "fee_percent"]) if (v[k] > 1) throw new Error(`${k} is a share and must be 1 or less`);
  if (v.avg_item_amount <= 0 || v.median_gap <= 0) throw new Error("item and care-gap amounts must be above 0");
  return v;
}

// users: active visitors in the month. Money in RM.
export function estimate(v, users = 1000) {
  const n = Number(users);
  if (!Number.isFinite(n) || n < 0) throw new Error("users must be a number of 0 or more");
  const donors = n * v.donor_rate;
  const gifts = donors * v.gifts_per_donor;
  const toCare = gifts * v.avg_gift;
  const tips = toCare * v.tip_share * v.tip_percent;
  const fees = gifts * v.fee_fixed + (toCare + tips) * v.fee_percent;
  const items = toCare / v.avg_item_amount;
  const checks = (items * v.minutes_per_check / 60) * v.hourly_wage;
  const freeUsers = (v.free_requests_per_day * 30) / Math.max(1, v.requests_per_user);
  const hosting = n > freeUsers ? v.paid_hosting_month : 0;
  const cost = fees + checks + hosting;
  return {
    users: n, donors, gifts, toCare, tips, fees, checks, hosting, cost, margin: tips - cost,
    costShare: toCare > 0 ? cost / toCare : 0, tipsCoverCost: tips >= cost, items, petsCovered: toCare / v.median_gap, freeUsers,
  };
}

export function scenarios(config, users = 1000, overrides = {}) {
  return Object.fromEntries(config.scenarios.map((s) => [s, estimate(inputsFor(config, s, overrides[s] || {}), users)]));
}
