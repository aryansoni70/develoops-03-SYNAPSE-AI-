"""
Builds the labelled training data for the local "Synapse Writer" model.

What the model learns: structured facts (the same fields the database holds) -> the business text
the planner needs to send. Three tasks:

  customer_message  order + customer + situation + tone + language  -> message to the customer
  staff_task        approved plan action + approver + why           -> task message (docs/08 format, exact)
  brief_summary     disruption + impact numbers                     -> short brief line for the manager

No external AI is used anywhere. Labels come from rules (the app's own message builders, ported) plus
rule-based paraphrase (tone, language, customer tier, cause, phrasing). All data is SIMULATED and is
labelled as such in the dataset card (ml/data/DATASET_CARD.md).

Usage:  python ml/make_dataset.py            (writes ml/data/*.jsonl, deterministic)
"""
from __future__ import annotations

import json
import random
from pathlib import Path

OUT = Path(__file__).parent / "data"
SEED = 7
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

SYSTEM = (
    "You are Synapse Writer, the drafting model of a disruption planner. You receive structured facts "
    "and write the requested text. Use only the given facts. Copy ids, numbers, times and names exactly. "
    "Never invent numbers."
)

# ---------------------------------------------------------------------------------------------
# Entity pools (database fields). "seen" entities appear in training; "unseen" ones only in the
# held-out test so we can measure generalisation. The demo seed (docs/04) is in "seen".
# ---------------------------------------------------------------------------------------------
CUSTOMERS_SEEN = [
    ("Sharma Electronics", "standard", "Mr Sharma"), ("Verma Mobile Point", "key", "Anita Verma"),
    ("Rahul Industries", "strategic", "Rahul Jain"), ("Nisha Traders", "standard", "Nisha Patel"),
    ("Gupta Telecom", "key", "Sanjay Gupta"), ("Indore Tech Hub", "standard", "Vikram Soni"),
    ("Malwa Mobiles", "key", "Pooja Rathore"), ("Saraswati Stores", "standard", "Dinesh Agrawal"),
    ("Narmada Networks", "strategic", "Kavita Joshi"), ("Bhawarkuan Gadgets", "standard", "Amit Dubey"),
]
CUSTOMERS_UNSEEN = [
    ("Tulsi Computers", "key", "Ramesh Tulsiani"), ("Holkar Digital", "strategic", "Meera Holkar"),
    ("Rajwada Retail", "standard", "Imran Qureshi"), ("Sapna Cables Corner", "standard", "Sapna Mishra"),
]
PRODUCTS_SEEN = [("P-USBC-1M", "USB-C cable · 1 m", "USBC-1M"), ("P-HDMI-2M", "HDMI cable · 2 m", "HDMI-2M"),
                 ("P-CHG-20W", "20 W fast charger", "CHG-20W"), ("P-EARB-1", "wired earphones", "EARB-1")]
PRODUCTS_UNSEEN = [("P-LAN-5M", "LAN cable · 5 m", "LAN-5M"), ("P-PWB-10K", "10000 mAh power bank", "PWB-10K")]
LOCATIONS_SEEN = [("depot", "Indore warehouse"), ("rau", "Rau shop"), ("vijay", "Vijay Nagar shop"),
                  ("palasia", "Palasia shop"), ("bhawarkuan", "Bhawarkuan shop")]
LOCATIONS_UNSEEN = [("sanwer", "Sanwer Road yard"), ("mhow", "Mhow shop")]
SUPPLIERS_SEEN = ["Central Cable Supply", "Palasia Electrical Wholesale", "Malwa Kabel Traders", "Narmada Power Parts"]
SUPPLIERS_UNSEEN = ["Dewas Component House", "Ujjain Wire Mart"]
STAFF_SEEN = [("Aarav Mehta", "manager"), ("Neha Joshi", "purchasing"), ("Imran Khan", "warehouse_supervisor"),
              ("Suresh Yadav", "driver"), ("Priya Sharma", "shop_staff"), ("Karan Verma", "shop_staff")]
STAFF_UNSEEN = [("Farhan Ali", "manager"), ("Lata Bhosle", "purchasing"), ("Mohit Chouhan", "driver")]
VEHICLES = [("MP09-AB-1234", "van"), ("MP09-CD-5678", "truck"), ("MP09-EF-4321", "van")]
COMPANIES = ["Indore Cable Retail", "Malwa Cable Retail", "Narmada Electronics"]

ROLE_LABEL = {"manager": "Operations manager", "purchasing": "Purchasing", "warehouse_supervisor": "Warehouse supervisor",
              "driver": "Driver", "shop_staff": "Shop staff"}
WHY = [
    "The supplier is paused, so this keeps the strategic order on time.",
    "Cheapest way to cover the shortfall inside the budget.",
    "Closest stock that can land before the due time.",
    "Keeps the locked order safe and costs less than the alternatives.",
    "Only option that arrives before the promised time.",
    "The truck is already on the road, so rerouting costs nothing extra.",
]
NOTES = ["Handle with care.", "Call me if the gate is closed.", "Use the side entrance.", "Confirm the count on arrival."]

# cause phrases per disruption type (disruptions.type in docs/04)
CAUSES = {
    "supplier_shutdown": {"en": "our supplier has paused deliveries", "hi": "हमारे सप्लायर की डिलीवरी रुकी है", "hing": "hamare supplier ki delivery ruki hui hai"},
    "shipment_delay": {"en": "an inbound shipment is delayed", "hi": "आने वाला माल देर से पहुँच रहा है", "hing": "aane wala maal late pahunch raha hai"},
    "quality_reject": {"en": "part of our stock failed the quality check", "hi": "हमारे स्टॉक का कुछ हिस्सा क्वालिटी जाँच में रिजेक्ट हुआ", "hing": "hamare stock ka kuch hissa quality check mein reject ho gaya"},
    "location_outage": {"en": "one of our locations is temporarily closed", "hi": "हमारा एक स्थान अस्थायी रूप से बंद है", "hing": "hamara ek location abhi band hai"},
    "demand_spike": {"en": "demand for this item has jumped", "hi": "इस सामान की माँग अचानक बढ़ गई है", "hing": "is item ki demand achanak badh gayi hai"},
}
SITUATIONS = ["late", "partial", "not_filled", "on_time_after_change"]
TONES = ["formal", "friendly", "urgent"]
LANGS = ["en", "hi", "hing"]


def time_label(local: str) -> str:
    date, _, time = local.partition("T")
    _, month, day = date.split("-")
    return f"{int(day)} {MONTHS[int(month) - 1]}" + (f", {time}" if time else "")


def rand_time(rng: random.Random, base_day: int | None = None) -> str:
    day = base_day or rng.randint(24, 30)
    return f"2027-03-{day:02d}T{rng.choice([9, 10, 11, 12, 14, 15, 16, 17]):02d}:{rng.choice(['00', '30'])}"


def later(rng: random.Random, t: str) -> str:
    d = int(t[8:10]) + rng.randint(0, 2)
    return f"2027-03-{min(d, 31):02d}T{rng.choice([9, 10, 11, 12, 14, 15, 16]):02d}:{rng.choice(['00', '30'])}"


# ---------------------------------------------------------------------------------------------
# Task 1: customer message
# ---------------------------------------------------------------------------------------------
def customer_message(rng: random.Random, unseen: bool) -> dict:
    cust = rng.choice(CUSTOMERS_UNSEEN if unseen else CUSTOMERS_SEEN)
    prod = rng.choice(PRODUCTS_UNSEEN if unseen else PRODUCTS_SEEN)
    name, tier, contact = cust
    order_id = f"PU-{rng.randint(100, 999)}"
    units = rng.choice([4, 5, 6, 8, 10, 12, 15, 20, 25, 40])
    due = rand_time(rng)
    situation = rng.choice(SITUATIONS)
    new_time = later(rng, due) if situation in ("late", "partial") else None
    tone, lang = rng.choice(TONES), rng.choice(LANGS)
    cause_type = rng.choice(list(CAUSES))
    if situation == "on_time_after_change":
        cause_type = "supplier_shutdown"
    company = rng.choice(COMPANIES)
    what = f"{units} units of {prod[1]}"
    d, nt = time_label(due), time_label(new_time) if new_time else None
    cause = CAUSES[cause_type][lang]
    greet_name = contact if rng.random() < 0.7 else name

    if lang == "en":
        hello = {"formal": f"Dear {greet_name},", "friendly": f"Hi {greet_name},", "urgent": f"Hello {greet_name}, an important update:"}[tone]
        body = {
            "late": rng.choice([
                f"{cause}, so your order {order_id} ({what}) will be ready on {nt} instead of {d}.",
                f"because {cause}, order {order_id} ({what}) is moving from {d} to {nt}.",
                f"{cause}. Your order {order_id} ({what}) will now be ready on {nt}, not {d}."]),
            "partial": rng.choice([
                f"{cause}. We can have part of your order {order_id} ({what}) ready on {d} and the rest on {nt}.",
                f"{cause}, so order {order_id} ({what}) will be split: part on {d}, the remainder on {nt}."]),
            "not_filled": rng.choice([
                f"{cause}, so we cannot fill your order {order_id} ({what}) by {d}. We would like to agree a new time with you.",
                f"{cause}. Order {order_id} ({what}) cannot be ready by {d}, and we want to fix a new time together."]),
            "on_time_after_change": rng.choice([
                f"your order {order_id} ({what}) will be ready on time, {d}.",
                f"good news: order {order_id} ({what}) stays on schedule for {d}."]),
        }[situation]
        if situation == "on_time_after_change":
            close = ""
        else:
            close = {"formal": " We apologise for the inconvenience. Please let us know what works for you.",
                     "friendly": " Sorry for the trouble. Which works for you?",
                     "urgent": " Please call us today so we can sort this out."}[tone]
            if tier == "strategic":
                close += " Our operations manager will call you personally."
            elif tier == "key":
                close += " We are treating your order as a priority."
    elif lang == "hi":
        hello = {"formal": f"नमस्ते {greet_name} जी,", "friendly": f"हैलो {greet_name} जी,", "urgent": f"{greet_name} जी, ज़रूरी सूचना:"}[tone]
        body = {
            "late": f"{cause}, इसलिए आपका ऑर्डर {order_id} ({what}) {d} की जगह {nt} तक तैयार होगा।",
            "partial": f"{cause}। ऑर्डर {order_id} ({what}) का कुछ हिस्सा {d} पर और बाकी {nt} तक तैयार होगा।",
            "not_filled": f"{cause}, इसलिए ऑर्डर {order_id} ({what}) {d} तक पूरा नहीं हो पाएगा। हम नया समय तय करने के लिए आपसे बात करना चाहेंगे।",
            "on_time_after_change": f"आपका ऑर्डर {order_id} ({what}) {d} पर समय से तैयार रहेगा।",
        }[situation]
        close = "" if situation == "on_time_after_change" else " असुविधा के लिए खेद है।"
        if situation != "on_time_after_change" and tier == "strategic":
            close += " हमारे ऑपरेशंस मैनेजर आपसे खुद बात करेंगे।"
    else:  # hinglish
        hello = {"formal": f"Namaste {greet_name} ji,", "friendly": f"Hi {greet_name} ji,", "urgent": f"{greet_name} ji, zaroori update:"}[tone]
        body = {
            "late": f"{cause}, isliye aapka order {order_id} ({what}) {d} ki jagah {nt} tak ready hoga.",
            "partial": f"{cause}. Order {order_id} ({what}) ka kuch hissa {d} ko aur baaki {nt} tak ready hoga.",
            "not_filled": f"{cause}, isliye order {order_id} ({what}) {d} tak poora nahi ho paayega. Naya time tay karne ke liye hum aapse baat karna chahenge.",
            "on_time_after_change": f"aapka order {order_id} ({what}) {d} par time se ready rahega.",
        }[situation]
        close = "" if situation == "on_time_after_change" else " Asuvidha ke liye khed hai."
        if situation != "on_time_after_change" and tier == "strategic":
            close += " Hamare operations manager aapko khud call karenge."

    text = f"{hello} {body}{close} — {company}"
    facts = [order_id, what, d] + ([nt] if nt and situation != "not_filled" else []) + [company]
    if lang == "en":
        pass
    inp = {
        "company": company, "customer": name, "contact_name": contact, "tier": tier,
        "order_id": order_id, "product": prod[1], "units": units, "due": d,
        "situation": situation, "new_time": nt or "none", "cause": cause_type,
        "tone": tone, "language": {"en": "English", "hi": "Hindi", "hing": "Hinglish"}[lang],
    }
    return {"task": "customer_message", "input": inp, "output": text, "facts": facts}


# ---------------------------------------------------------------------------------------------
# Task 2: staff task message (docs/08 task message format, same lines as task-message.ts)
# ---------------------------------------------------------------------------------------------
def staff_task(rng: random.Random, unseen: bool) -> dict:
    kind = rng.choice(["transfer", "buy", "expedite", "reroute", "call_customer"])
    prod = rng.choice(PRODUCTS_UNSEEN if unseen else PRODUCTS_SEEN)
    locs = LOCATIONS_UNSEEN + LOCATIONS_SEEN[:2] if unseen else LOCATIONS_SEEN
    sups = SUPPLIERS_UNSEEN if unseen else SUPPLIERS_SEEN
    staff = rng.choice(STAFF_UNSEEN if unseen else STAFF_SEEN)
    approver = rng.choice([s for s in (STAFF_UNSEEN if unseen else STAFF_SEEN) if s[1] in ("manager", "purchasing")])
    cust = rng.choice(CUSTOMERS_UNSEEN if unseen else CUSTOMERS_SEEN)
    task_id = f"T-{rng.randint(1, 120):03d}"
    units = rng.choice([4, 5, 6, 8, 10, 12, 15, 20])
    eta = rand_time(rng)
    order_id = f"PU-{rng.randint(100, 999)}"
    order_due = rand_time(rng)
    order_units = rng.choice([4, 6, 8, 10, 12])
    approved_at = f"2027-03-{rng.randint(22, 25):02d} {rng.randint(8, 18):02d}:{rng.choice(['00', '15', '30', '45'])}"
    why = rng.choice(WHY) if rng.random() < 0.8 else None
    note = rng.choice(NOTES) if rng.random() < 0.35 else None
    veh = rng.choice(VEHICLES)
    driver = rng.choice(STAFF_UNSEEN if unseen else STAFF_SEEN)[0]
    to_loc, from_loc = rng.sample(locs, 2)
    supplier = rng.choice(sups)
    phone = f"98{rng.randint(10000000, 99999999)}"
    product_text = f"{prod[1]} ({prod[2]})"
    for_line = f"{order_id} · {cust[0]} ({cust[1]} customer) · due {time_label(order_due)}"
    label = {"transfer": "Dispatch", "buy": "Purchase", "expedite": "Expedite", "reroute": "Reroute", "call_customer": "Call customer"}[kind]

    if kind == "call_customer":
        due = f"before {time_label(order_due)}"
        lines = [f"Call {cust[0]} ({cust[2]}, {phone}) about {order_id} ({order_units} units, due {time_label(order_due)}).",
                 f'Say: "Your order will be ready on {time_label(eta)} instead."', "Record the answer in the task."]
        facts = [cust[0], phone, order_id, time_label(order_due), time_label(eta)]
    elif kind == "reroute":
        due = time_label(eta)
        ship = f"PO-{rng.randint(400, 499)}"
        lines = [f"{'Truck' if veh[1] == 'truck' else 'Van'} {veh[0]}: do not unload {ship} at {from_loc[1]}.",
                 f"Take {units} × {product_text} to {to_loc[1]} by {time_label(eta)}.", f"For:  {for_line}"]
        facts = [veh[0], ship, from_loc[1], to_loc[1], f"{units} × {product_text}", time_label(eta)]
    else:
        due = time_label(eta)
        lines = [f"{'Order' if kind == 'buy' else 'Send'} {units} × {product_text}",
                 f"From: {supplier if kind in ('buy', 'expedite') else from_loc[1]}", f"To:   {to_loc[1]}", f"For:  {for_line}"]
        if kind == "transfer":
            lines.append(f"Vehicle: {veh[0]} (driver {driver})")
        facts = [f"{units} × {product_text}", to_loc[1], order_id, time_label(order_due)]
    if note and kind != "call_customer":
        lines.append(f"Note: {note}")
    text = "\n".join([
        f"Task {task_id} · {label} · due {due}",
        f"Approved by {approver[0]} ({ROLE_LABEL[approver[1]]}) at {approved_at}", "",
        *lines,
        *([ "", f"Why: {why}"] if why else []),
        "", "Reply in the app: Acknowledge · Start · Done · Can't do it",
    ])
    inp = {"task_id": task_id, "action_type": kind, "assignee": staff[0], "approver": approver[0], "approver_role": approver[1],
           "approved_at": approved_at, "product": product_text, "units": units, "from": supplier if kind in ("buy", "expedite") else from_loc[1],
           "to": to_loc[1], "eta": time_label(eta), "order_id": order_id, "customer": cust[0], "tier": cust[1],
           "order_due": time_label(order_due), "order_units": order_units, "vehicle": f"{veh[0]} ({veh[1]})", "driver": driver,
           "shipment_id": ship if kind == "reroute" else "none", "contact": f"{cust[2]}, {phone}",
           "why": why or "none", "note": note or "none"}
    if kind == "call_customer":
        inp["say"] = f"Your order will be ready on {time_label(eta)} instead."
    return {"task": "staff_task", "input": inp, "output": text, "facts": facts + ([why] if why else [])}


# ---------------------------------------------------------------------------------------------
# Task 3: brief summary
# ---------------------------------------------------------------------------------------------
def brief_summary(rng: random.Random, unseen: bool) -> dict:
    dtype = rng.choice(list(CAUSES))
    entity = rng.choice(SUPPLIERS_UNSEEN if unseen else SUPPLIERS_SEEN) if dtype in ("supplier_shutdown", "quality_reject") else rng.choice((LOCATIONS_UNSEEN if unseen else LOCATIONS_SEEN))[1]
    hours = rng.choice([6, 12, 24, 48, 72, 168])
    at_risk = rng.randint(1, 6)
    short_units = rng.randint(2, 30)
    first_order = f"PU-{rng.randint(100, 999)}"
    first_time = time_label(rand_time(rng))
    budget = rng.choice([500, 800, 1200, 1500])
    cost_a = rng.choice([220, 300, 360, 480, 620, 720])
    cost_b = cost_a + rng.choice([60, 100, 140])
    saved_a = rng.randint(1, at_risk)
    saved_b = max(1, saved_a - rng.choice([0, 1]))
    span = f"{hours // 24} days" if hours % 24 == 0 and hours >= 24 else f"{hours} hours"
    what = {"supplier_shutdown": f"{entity} is paused for {span}", "shipment_delay": f"a shipment to {entity} is {hours} hours late",
            "quality_reject": f"stock from {entity} was rejected", "location_outage": f"{entity} is closed for {span}",
            "demand_spike": f"demand at {entity} is up sharply"}[dtype]
    fits_a = "within" if cost_a <= budget else "over"
    text = rng.choice([
        f"{what[0].upper()}{what[1:]}. {at_risk} orders are at risk and {short_units} units are short; the first to break is {first_order} on {first_time}. "
        f"The best plan saves {saved_a} orders for ₹{cost_a}, {fits_a} the ₹{budget} budget.",
        f"{what[0].upper()}{what[1:]}, putting {at_risk} orders at risk ({short_units} units short). First breach: {first_order} on {first_time}. "
        f"Plan A saves {saved_a} for ₹{cost_a}; plan B saves {saved_b} for ₹{cost_b}. Budget: ₹{budget}.",
    ])
    facts = [str(at_risk), str(short_units), first_order, first_time, f"₹{cost_a}", f"₹{budget}"]
    inp = {"disruption_type": dtype, "entity": entity, "hours": hours, "orders_at_risk": at_risk, "units_short": short_units,
           "first_breach_order": first_order, "first_breach_time": first_time, "budget": f"₹{budget}",
           "plan_a_cost": f"₹{cost_a}", "plan_a_saves": saved_a, "plan_b_cost": f"₹{cost_b}", "plan_b_saves": saved_b}
    return {"task": "brief_summary", "input": inp, "output": text, "facts": facts}


GENERATORS = {"customer_message": customer_message, "staff_task": staff_task, "brief_summary": brief_summary}


def to_chat(rec: dict) -> dict:
    user = f"TASK: {rec['task']}\n" + "\n".join(f"{k}: {v}" for k, v in rec["input"].items())
    return {"messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user},
                         {"role": "assistant", "content": rec["output"]}]}


def build(n_by_task: dict[str, int], seed: int, unseen: bool) -> list[dict]:
    rng = random.Random(seed)
    rows, seen_keys = [], set()
    for task, n in n_by_task.items():
        made, tries = 0, 0
        while made < n and tries < n * 50:
            tries += 1
            rec = GENERATORS[task](rng, unseen)
            key = json.dumps(rec["input"], sort_keys=True)
            if key in seen_keys:
                continue
            seen_keys.add(key)
            rows.append(rec)
            made += 1
    rng.shuffle(rows)
    return rows


def write(name: str, rows: list[dict], with_meta: bool) -> None:
    with open(OUT / f"{name}.jsonl", "w", encoding="utf-8") as f:
        for r in rows:
            line = to_chat(r)
            if with_meta:
                line["meta"] = {"task": r["task"], "facts": r["facts"]}
            f.write(json.dumps(line, ensure_ascii=False) + "\n")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    train = build({"customer_message": 3000, "staff_task": 1800, "brief_summary": 1200}, SEED, unseen=False)
    train_inputs = {json.dumps(r["input"], sort_keys=True) for r in train}
    val = [r for r in build({"customer_message": 150, "staff_task": 90, "brief_summary": 60}, SEED + 1, unseen=False)
           if json.dumps(r["input"], sort_keys=True) not in train_inputs]
    test_seen = [r for r in build({"customer_message": 100, "staff_task": 60, "brief_summary": 40}, SEED + 2, unseen=False)
                 if json.dumps(r["input"], sort_keys=True) not in train_inputs]
    test_unseen = build({"customer_message": 100, "staff_task": 60, "brief_summary": 40}, SEED + 3, unseen=True)
    write("train", train, with_meta=False)
    write("val", val, with_meta=True)
    write("test_seen", test_seen, with_meta=True)
    write("test_unseen", test_unseen, with_meta=True)
    counts = {n: len(r) for n, r in [("train", train), ("val", val), ("test_seen", test_seen), ("test_unseen", test_unseen)]}
    (OUT / "DATASET_CARD.md").write_text(
        "# Synapse Writer dataset (SIMULATED)\n\n"
        "All rows are synthetic. Facts come from entity pools shaped like the database tables "
        "(customers, orders, products, locations, suppliers, employees, vehicles, disruptions). "
        "Labels are written by rules (ported from the app's message builders) with rule-based paraphrase over "
        "tone (formal/friendly/urgent), language (English/Hindi/Hinglish), customer tier, cause and phrasing. "
        "No external AI/ML service produced any text.\n\n"
        f"Rows: {json.dumps(counts)}\n\n"
        "`test_unseen` uses customers, products, locations, suppliers and staff that never appear in training.\n",
        encoding="utf-8")
    print("wrote", counts, "->", OUT)


if __name__ == "__main__":
    main()
