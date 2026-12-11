import { describe, expect, it } from "vitest";
import { checkMapping, guessMapping, guessTarget, mapRows, type ImportRefs } from "./import.ts";

const refs: ImportRefs = {
  today: "2027-03-25",
  customers: [{ id: "C-ONE", name: "Existing Co" }],
  products: [{ id: "P-1", name: "Widget", sku: "W-1", unitPrice: 150 }],
  locations: [{ id: "depot", name: "Main depot" }, { id: "rau", name: "Rau shop" }],
  suppliers: [{ id: "S-1", name: "Acme Supply" }],
  employees: [{ id: "E-1", name: "Asha Rao" }],
  orderIds: ["O-1"],
  inventoryKeys: ["depot:P-1"],
  supplierProductKeys: [],
};
const rows = (...r: Record<string, string>[]) => r;

describe("import header matching", () => {
  it("maps odd customer headers by synonym and picks the target", () => {
    const headers = ["Account", "Segment", "Since", "Mobile", "Contact Person"];
    expect(guessMapping("customers", headers)).toEqual({ Account: "name", Segment: "tier", Since: "customerSince", Mobile: "phone", "Contact Person": "contactName" });
    expect(guessTarget(headers).target).toBe("customers");
    expect(guessTarget(["Supplier", "SKU", "Cost", "Lead time", "Capacity", "Delivers to"]).target).toBe("supplier_products");
    expect(guessTarget(["Location", "SKU", "Stock", "Safety"]).target).toBe("inventory");
    expect(guessTarget(["zzz", "qqq"]).target).toBeNull();
  });

  it("reports a bad mapping before any row is read", () => {
    const headers = ["Account", "Segment"];
    expect(checkMapping("customers", headers, { Account: "name", Segment: "tier" })).toEqual([]);
    expect(checkMapping("customers", headers, { Segment: "tier" })[0]).toMatch(/required field "Name"/);
    expect(checkMapping("customers", headers, { Account: "name", Segment: "name" })[0]).toMatch(/Both "Account" and "Segment"/);
    expect(checkMapping("customers", headers, { Account: "name", Nope: "tier" })[0]).toMatch(/no column "Nope"/);
    expect(checkMapping("customers", headers, { Account: "name", Segment: "bogus" })[0]).toMatch(/not a Customers field/);
  });
});

describe("import row checks", () => {
  const mapping = { Account: "name", Segment: "tier", Since: "customerSince" };

  it("accepts good customers, creates ids, updates by name, and reports bad rows by line", () => {
    const result = mapRows("customers", rows(
      { Account: "Brand New Ltd", Segment: "VIP", Since: "12/03/2019" },
      { Account: "existing co", Segment: "key", Since: "2020" },
      { Account: "Bad Tier", Segment: "platinumish", Since: "2021-01-01" },
      { Account: "", Segment: "key", Since: "2021" },
      { Account: "Bad Date", Segment: "key", Since: "yesterday" },
      { Account: "Brand New Ltd", Segment: "key", Since: "2021" },
      { Account: "", Segment: "", Since: "" },
    ), mapping, refs);
    expect(result.rows.map(r => [r.line, r.key, r.isNew])).toEqual([[2, "C-BRAND-NEW-LTD", true], [3, "C-ONE", false]]);
    expect(result.rows[0]!.values).toMatchObject({ name: "Brand New Ltd", tier: "strategic", customerSince: "2019-03-12" });
    expect(result.rows[1]!.values).toEqual({ name: "existing co", tier: "key", customerSince: "2020" }); // an update only carries what the file gave
    expect(result.errors.map(e => [e.line, e.field])).toEqual([[4, "tier"], [5, "name"], [6, "customerSince"], [7, "name"]]);
    expect(result.errors[0]!.message).toMatch(/must be one of strategic, key, standard/);
    expect(result.errors[3]!.message).toMatch(/Repeats line 2/);
  });

  it("new customers get defaults; unmapped required fields stop the import", () => {
    const r = mapRows("customers", rows({ Account: "Solo" }), { Account: "name" }, refs);
    expect(r.rows[0]!.values).toMatchObject({ tier: "standard", customerSince: "2027-03-25" });
    expect(mapRows("customers", rows({ Account: "Solo" }), {}, refs).unmappedRequired).toEqual(["name"]);
  });

  it("orders resolve customer, product and shop by id or name and default the price", () => {
    const m = { Client: "customer", Shop: "location", Qty: "units", Deadline: "due" };
    const r = mapRows("orders", rows(
      { Client: "Existing Co", Shop: "Rau shop", Qty: "8", Deadline: "2027-03-27 16:00" },
      { Client: "Nobody", Shop: "rau", Qty: "8", Deadline: "2027-03-27 16:00" },
      { Client: "C-ONE", Shop: "Mars", Qty: "8", Deadline: "2027-03-27 16:00" },
      { Client: "C-ONE", Shop: "rau", Qty: "0", Deadline: "2027-03-27 16:00" },
      { Client: "C-ONE", Shop: "rau", Qty: "3", Deadline: "2027-13-40 16:00" },
    ), m, refs);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.values).toMatchObject({ id: "ORD-0002", customerId: "C-ONE", productId: "P-1", locationId: "rau", units: 8, due: "2027-03-27T16:00", unitPrice: 150 });
    expect(r.errors.map(e => e.field)).toEqual(["customer", "location", "units", "due"]);
  });

  it("inventory and supplier products: pairs, destinations, duplicates", () => {
    const inv = mapRows("inventory", rows({ Site: "Main depot", Stock: "1,200" }, { Site: "rau", Stock: "-4" }, { Site: "Main depot", Stock: "5" }), { Site: "location", Stock: "onHand" }, refs);
    expect(inv.rows.map(r => [r.key, r.isNew, r.values.onHand])).toEqual([["depot:P-1", false, 1200]]);
    expect(inv.errors.map(e => e.line)).toEqual([3, 4]);
    const sp = mapRows("supplier_products", rows(
      { S: "Acme Supply", C: "₹55", L: "36", Cap: "300", D: "rau; Main depot" },
      { S: "Acme Supply", C: "55", L: "36", Cap: "300", D: "moon" },
    ), { S: "supplier", C: "unitCost", L: "leadTimeHours", Cap: "capacityPerDay", D: "destinations" }, refs);
    expect(sp.rows[0]!.values).toMatchObject({ supplierId: "S-1", productId: "P-1", unitCost: 55, destinations: ["rau", "depot"] });
    expect(sp.errors[0]).toMatchObject({ line: 3, field: "destinations" });
  });

  it("employees and suppliers normalise roles, shifts and reliability", () => {
    const e = mapRows("employees", rows({ N: "New Hire", J: "Shop", Base: "Rau shop", On: "no", Sk: "dispatch; loading" }, { N: "Bad", J: "astronaut", Base: "", On: "", Sk: "" }), { N: "name", J: "role", Base: "location", On: "onShift", Sk: "skills" }, refs);
    expect(e.rows[0]!.values).toMatchObject({ name: "New Hire", role: "shop_staff", locationId: "rau", onShift: false, skills: ["dispatch", "loading"] });
    expect(e.errors[0]).toMatchObject({ line: 3, field: "role" });
    const s = mapRows("suppliers", rows({ N: "Fresh Supply", R: "92%", K: "primary" }, { N: "Over", R: "250%", K: "" }), { N: "name", R: "reliability", K: "kind" }, refs);
    expect(s.rows[0]!.values).toMatchObject({ reliability: 0.92, kind: "primary" });
    expect(s.errors).toHaveLength(1);
  });
});
