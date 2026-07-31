"""
Verify sidebar RBAC gates by mirroring what ERP.can() will compute at
runtime, given the seeded permission matrix in Permissions.gs and the
data-perm / data-role-any / data-role attributes in Sidebar.html.

Prints a full matrix (role × sidebar item) so a human can eyeball
whether the effective sidebar for each role matches the intended
policy. Run:

  python3 tools/verify_sidebar_rbac.py

No dependencies outside the stdlib. Non-zero exit only on parse errors,
not on policy differences — the output IS the audit.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PERMS_FILE = ROOT / "src" / "00-config" / "Permissions.gs"
SIDEBAR_FILE = ROOT / "src" / "ui" / "layouts" / "Sidebar.html"

RANK = {"all": 3, "team": 2, "own": 1}


def parse_permissions():
    """Extract PERMISSION_MATRIX as {role: [(resource, action, scope), ...]}."""
    text = PERMS_FILE.read_text()
    # Grab the whole PERMISSION_MATRIX = Object.freeze({ ... });
    match = re.search(
        r"const\s+PERMISSION_MATRIX\s*=\s*Object\.freeze\(\{(.*)\}\);",
        text, re.DOTALL)
    if not match:
        print("ERROR: could not locate PERMISSION_MATRIX in Permissions.gs",
              file=sys.stderr)
        sys.exit(1)
    body = match.group(1)

    matrix = {}
    # Match "ROLE_CODE: [ ... ],"
    for role_match in re.finditer(
            r"([A-Z_]+):\s*\[(.*?)\],\s*(?=[A-Z_]+:|//|$)",
            body, re.DOTALL):
        role = role_match.group(1)
        entries_blob = role_match.group(2)
        entries = []
        for e in re.finditer(
                r"\{\s*resource:\s*'([^']+)',\s*action:\s*'([^']+)',\s*scope:\s*'([^']+)'\s*\}",
                entries_blob):
            entries.append((e.group(1), e.group(2), e.group(3)))
        matrix[role] = entries
    return matrix


def parse_sidebar():
    """
    Extract each nav item: (label, gate_kind, gate_value).
      gate_kind ∈ {'perm', 'role-any', 'role', 'none'}
      gate_value:
        perm     → "resource:action:scope"
        role-any → ["A", "B", ...]
        role     → "ADMIN"
        none     → None
    """
    text = SIDEBAR_FILE.read_text()
    items = []
    # Each <li class="nav-item" ... > ... <a ... > label </a> ... </li>
    for li in re.finditer(
            r'<li\s+class="nav-item[^"]*"([^>]*)>\s*<a[^>]*href="#/([^"]+)"[^>]*data-route="([^"]+)"[^>]*>\s*<span[^>]*>[^<]*</span>\s*([^<]+)',
            text):
        attrs, _href, route, label = li.groups()
        label = label.strip()
        gate = ("none", None)
        m = re.search(r'data-perm="([^"]+)"', attrs)
        if m:
            gate = ("perm", m.group(1))
        else:
            m = re.search(r'data-role-any="([^"]+)"', attrs)
            if m:
                gate = ("role-any",
                        [x.strip() for x in m.group(1).split(",") if x.strip()])
            else:
                m = re.search(r'data-role="([^"]+)"', attrs)
                if m:
                    gate = ("role", m.group(1))
        items.append((label, route, gate))
    return items


def can(perms, resource, action, scope):
    required = RANK.get(scope, 1)
    for p_res, p_act, p_sco in perms:
        res_ok = p_res == "*" or p_res == resource
        act_ok = p_act == "*" or p_act == action
        if not (res_ok and act_ok):
            continue
        eff_scope = "all" if (p_res == "*" or p_act == "*") else p_sco
        if RANK.get(eff_scope, 0) >= required:
            return True
    return False


def can_route(role_code, matrix, gate):
    kind, val = gate
    if kind == "none":
        return True
    if kind == "perm":
        parts = val.split(":")
        res, act = parts[0], parts[1]
        sco = parts[2] if len(parts) >= 3 else "own"
        return can(matrix.get(role_code, []), res, act, sco)
    if kind == "role-any":
        return role_code in val
    if kind == "role":
        return role_code == val
    return False


def main():
    matrix = parse_permissions()
    items = parse_sidebar()

    roles = ["ADMIN", "DIRECTOR", "FINANCE", "OM", "PM", "SUPERVISOR",
             "EMPLOYEE", "CLIENT"]

    # Header
    label_w = max(len(l) for l, _, _ in items) + 2
    print()
    print("Sidebar RBAC audit — after gate revision")
    print("=" * (label_w + 3 * len(roles) + 20))
    print(
        f"{'Item':<{label_w}}  {'Gate':<38}  " +
        "  ".join(f"{r[:5]:<5}" for r in roles)
    )
    print("-" * (label_w + 38 + 2 + 3 * len(roles) + 3))

    for label, _route, gate in items:
        gate_desc = ""
        if gate[0] == "perm":
            gate_desc = f"perm {gate[1]}"
        elif gate[0] == "role-any":
            gate_desc = f"role in [{','.join(gate[1])}]"
        elif gate[0] == "role":
            gate_desc = f"role = {gate[1]}"
        else:
            gate_desc = "(none)"

        cells = []
        for r in roles:
            visible = can_route(r, matrix, gate)
            cells.append("  ✅ " if visible else "  ❌ ")
        print(f"{label:<{label_w}}  {gate_desc:<38}  " + "  ".join(cells))

    print()
    print("Per-role visible sidebar summary:")
    print("=" * 70)
    for r in roles:
        visible = [label for label, _route, gate in items
                   if can_route(r, matrix, gate)]
        print(f"\n{r} ({len(visible)} items):")
        for v in visible:
            print(f"  • {v}")


if __name__ == "__main__":
    main()
