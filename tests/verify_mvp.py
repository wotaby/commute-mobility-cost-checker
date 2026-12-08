#!/usr/bin/env python3
"""BL-053 verify: runs app.js core logic under node and checks T01-T06 + edge cases."""
import json, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0

def calc(inp):
    js = "const a=require(%s);const r=a.compute(%s);console.log(JSON.stringify({r:r,cl:a.checklist(r)}));" % (
        json.dumps(os.path.join(ROOT, "app.js")), json.dumps(inp))
    p = subprocess.run(["node", "-e", js], capture_output=True, encoding="utf-8")
    if p.returncode != 0:
        raise RuntimeError(p.stderr)
    return json.loads(p.stdout)

def check(name, cond, detail=""):
    global passed, failed
    if cond: passed += 1; print("PASS", name)
    else: failed += 1; print("FAIL", name, detail)

def tot(res, rid): return next(x for x in res["r"]["routes"] if x["id"] == rid)["total"]

# T01 4 years, 5d/wk, 15min -> purchase cheapest vs sub/share
r = calc({"months": 48, "daysPerWeek": 5, "oneWayMin": 15, "passMonthly": 20000, "mopedPrice": 200000})
check("T01 buy cheaper than sub", tot(r, "buy") < tot(r, "sub"))
check("T01 buy cheaper than share", tot(r, "buy") < tot(r, "share"))
check("T01 best is buy", r["r"]["best"]["id"] == "buy", r["r"]["best"]["id"])
# T02 12 months: sub or pass beats/ties buy (within 10%)
r = calc({"months": 12, "daysPerWeek": 5, "oneWayMin": 15, "passMonthly": 6000})
check("T02 sub or pass <= buy*1.1", min(tot(r, "sub"), tot(r, "pass")) <= tot(r, "buy") * 1.1)
# T03 light use -> share cheapest vs pass/buy
r = calc({"months": 24, "daysPerWeek": 2, "oneWayMin": 10, "shareService": "hello"})
check("T03 share best", r["r"]["best"]["id"] == "share", r["r"]["best"]["id"])
# T04 LUUP 35min x5 -> share alert
r = calc({"months": 12, "daysPerWeek": 5, "oneWayMin": 35, "shareService": "luup"})
check("T04 share alert fires", any(a["id"] == "share" for a in r["r"]["alerts"]))
check("T04 luup per ride 925", next(x for x in r["r"]["routes"] if x["id"] == "share")["perRide"] == 925)
# T05 moped jibaiseki + tax
r12 = calc({"months": 12})["r"]; r24 = calc({"months": 24})["r"]
m12 = next(x for x in r12["routes"] if x["id"] == "moped"); m24 = next(x for x in r24["routes"] if x["id"] == "moped")
check("T05 12m jibai 7730 + tax 2000", m12["jibai"] == 7730 and m12["tax"] == 2000, m12)
check("T05 24m jibai 9630 + tax 4000", m24["jibai"] == 9630 and m24["tax"] == 4000, m24)
# T06 zero / garbage input -> no NaN
for inp in [{k: 0 for k in ["months", "oneWayMin", "daysPerWeek", "parkingMonthly", "insuranceYearly", "buyPrice", "subMonthly", "passMonthly", "mopedPrice"]},
            {"months": "abc", "oneWayMin": -5, "daysPerWeek": None}, {}]:
    r = calc(inp)
    bad = [x for x in r["r"]["routes"] if x["total"] != x["total"] or x["monthly"] != x["monthly"] or abs(x["total"]) == float("inf")]
    check("T06 no NaN/Inf for %s" % list(inp.items())[:2], not bad and r["r"]["best"] is not None)
check("T06 zero subMonthly breakeven safe", calc({"subMonthly": 0})["r"]["breakeven"] is None)
# edge: checklist and alerts present, ticket amounts
r = calc({})
check("checklist has items", r["cl"].count("□") >= 8)
txt = json.dumps(r["r"]["alerts"], ensure_ascii=False)
check("ticket amounts 12,000/6,000/5,000", all(s in txt for s in ["12,000円", "6,000円", "5,000円"]))
check("4 alerts", len(r["r"]["alerts"]) == 4)
# static files
html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
check("html has badge+disclaimer", "参考目安（2026年12月時点）" in html and "免責" in html)
check("no external CDN", "http://" not in html and "https://" not in html)
check("localStorage key", "bl053_commute_mobility_v1" in open(os.path.join(ROOT, "app.js"), encoding="utf-8").read())
print("passed=%d failed=%d" % (passed, failed))
sys.exit(1 if failed else 0)
