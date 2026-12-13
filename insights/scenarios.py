"""Run python insights/scenarios.py in Dashboard-Disperkim.
Use only the demo fixtures, never the live API. No changes to any quota or document.
"""
import ast
import csv
from pathlib import Path
from fractions import Fraction
from math import ceil

out=Path(__file__).resolve().parent
js=(out.parent/'demo/demo-api.js').read_text(encoding='utf-8')
def config(key):
    return ast.literal_eval('{'+js.split(key,1)[1].split('}',1)[0]+'}')

quotas=config('const KUOTA = {')
received=config('[Y]: {')
assert quotas.keys()==received.keys()
targets={k:sum(v) for k,v in quotas.items()}
actual={k:sum(min(t,n) for t,n in zip(quotas[k],received[k],strict=True)) for k in quotas}
assert all(t>0 for t in targets.values())
assert (sum(actual.values()),sum(targets.values()))==(147,210)
records=[]
for policy in ('lowest_share','largest_gap'):
    complete=actual.copy()
    for budget in range(sum(targets.values())-sum(actual.values())+1):
        assert sum(complete.values())==147+budget
        assert all(actual[k]<=complete[k]<=targets[k] for k in targets)
        floor=min(Fraction(complete[k],targets[k]) for k in targets)
        if policy=='lowest_share':
            # No higher minimum can be achieved with this budget.
            required=sum(max(0,int(floor*targets[k])+1-actual[k]) for k in targets)
            assert required>budget
        for k in targets:
            records.append(dict(policy=policy,additional=budget,division=k,target=targets[k],
                before=actual[k],assigned=complete[k]-actual[k],after=complete[k],
                pct=round(100*complete[k]/targets[k],3)))
        remaining=[k for k in targets if complete[k]<targets[k]]
        if not remaining:
            break
        # Re-evaluate after each additional eligible report. Break ties alphabetically.
        def priority(k):
            if policy=='lowest_share':
                return Fraction(complete[k],targets[k]), k
            return complete[k]-targets[k], k
        complete[min(remaining,key=priority)]+=1
with (out/'scenarios.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=records[0].keys())
    w.writeheader()
    w.writerows(records)
for p in (70,80,90,100):
    print(p, sum(max(0,ceil(Fraction(p*t,100))-actual[k]) for k,t in targets.items()))
