"""Read only the demo configuration. No production file metadata or login required."""
import ast
import csv
import re
from pathlib import Path

out = Path(__file__).resolve().parent
js = (out.parent/'demo/demo-api.js').read_text(encoding='utf-8')
def read_object(marker):
    body = js.split(marker,1)[1].split('}',1)[0]
    return ast.literal_eval('{'+body+'}')
quota = read_object('const KUOTA = {')
sample = read_object('[Y]: {')
assert quota.keys() == sample.keys()
rows = []
for name, targets in quota.items():
    assert len(targets) == len(sample[name]) == 4
    gaps = [max(t-a, 0) for t,a in zip(targets, sample[name])]
    n = sum(targets)
    need = sum(gaps)
    rows.append([name,n,n-need,need,round(100*(1-need/n),2),*gaps[:3]])
assert sum(row[1] for row in rows)==210 and all(0<=r[2]<=r[1] for r in rows)
with (out/'results.csv').open('w', newline='',encoding='utf-8') as file:
    w = csv.writer(file)
    w.writerow(['division','target','fulfilled','gap','completion_pct','missing_lk','missing_pi','missing_pk'])
    w.writerows(sorted(rows, key=lambda row:-row[3]))

