import {analyze, DAY, shiftStart} from "./ronza-metrics.js";

// Align each bucket with the same elapsed time in the preceding period.
export function salesTrend(sales, from, days, cutoff) {
  const start = shiftStart(from), span = days * DAY;
  const width = Math.max(1, Math.ceil(days / 12)) * DAY;
  const end = Math.min(start + span, cutoff);
  const buckets = [];
  for (let lo = start; lo < end; lo += width) {
    const hi = Math.min(lo + width, end);
    buckets.push({lo, hi, current: [], previous: []});
  }
  for (const sale of sales) {
    const stamp = sale.createdAt.toMillis();
    const prior = stamp < start;
    const aligned = prior ? stamp + span : stamp;
    if (aligned < start || aligned >= end) continue;
    buckets[Math.floor((aligned - start) / width)][prior ? "previous" : "current"].push(sale);
  }
  return buckets.map(({lo, hi, current, previous}) => ({
    lo, hi, current: analyze(current), previous: analyze(previous)
  }));
}

// Revenue = number of invoices × average invoice. Use the previous basket
// as the baseline so the two contributions add exactly to the revenue change.
export function revenueDrivers(current, previous) {
  if (!previous.count || !current.count || previous.invalid || current.invalid) return null;
  const oldBasket = previous.revenue / previous.count;
  const basket = current.revenue / current.count;
  return {
    volume: (current.count - previous.count) * oldBasket,
    basket: current.count * (basket - oldBasket)
  };
}

// Compare contribution at today's protected cost with and without a campaign.
export function campaignScenario({base, cost, price, normalUnits, spend, stock, floor}) {
  if (![base,cost,price,normalUnits,spend,stock,floor].every(Number.isFinite) ||
      cost <= 0 || price <= cost || price >= base || normalUnits <= 0 || spend < 0 ||
      stock < 0 || floor < 0 || floor >= 100 || (price - cost) / price * 100 + 1e-8 < floor) return null;
  const margin = price - cost;
  const threshold = (normalUnits * (base - cost) + spend) / margin;
  const needed = Math.ceil(threshold - Number.EPSILON * Math.max(1, threshold) * 4);
  return {needed, feasible: needed <= stock, lift: (needed / normalUnits - 1) * 100};
}
