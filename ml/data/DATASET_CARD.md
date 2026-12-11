# Synapse Writer dataset (SIMULATED)

All rows are synthetic. Facts come from entity pools shaped like the database tables (customers, orders, products, locations, suppliers, employees, vehicles, disruptions). Labels are written by rules (ported from the app's message builders) with rule-based paraphrase over tone (formal/friendly/urgent), language (English/Hindi/Hinglish), customer tier, cause and phrasing. No external AI/ML service produced any text.

Rows: {"train": 6000, "val": 300, "test_seen": 200, "test_unseen": 200}

`test_unseen` uses customers, products, locations, suppliers and staff that never appear in training.
