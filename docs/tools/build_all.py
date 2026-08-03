"""One-shot builder that regenerates the entire LA-ITPS ERP documentation
suite in Word format. Run from any directory:

    cd docs/tools && python3 build_all.py

Outputs land in docs/word/.
"""

import importlib

# Each module registers a `save(...)` on import; we just import them in
# order so that any shared helpers stay stateless between runs.
MODULES = [
    "gen_technical",
    "gen_admin",
    "gen_user",
    "gen_migration",
    "gen_troubleshooting",
    "gen_qa",
    "gen_uat",
    "gen_simulasi",
    "gen_budget_sim",
]

for mod_name in MODULES:
    importlib.import_module(mod_name)
