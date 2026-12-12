from pathlib import Path
import csv

folder = Path(__file__).resolve().parent
with (folder / 'results.csv').open(encoding='utf-8-sig') as f:
    data = list(csv.DictReader(f))

rows = []
# Missing documents per type. Only the initial demo state is used.
columns = ['division','LK','PI','PK','total','share_of_backlog_pct']
total = sum(int(r['gap']) for r in data)
for r in data:
    missing = [int(r['missing_'+t]) for t in ('lk','pi','pk')]
    assert sum(missing)==int(r['gap'])
    rows.append([r['division'],*missing,sum(missing),round(sum(missing)*100/total,2)])
assert sum(r[4] for r in rows)==63

assert rows and all(len(r) == len(columns) for r in rows)
with (folder / 'detail.csv').open('w', newline='', encoding='utf-8') as f:
    writer = csv.writer(f)
    writer.writerow(columns)
    writer.writerows(rows)
