"""Find the AlphaEarth (AEF v1) annual COG that covers a point, for every year, from the dataset's own index.
The index (aef_index.parquet, 78 MB) is read over HTTP by ranges: the footer first, then only the columns needed.
Usage: python -I -X utf8 -u aef_index.py <lon> <lat> <out.json>
"""
import json, sys, time
import fsspec, pyarrow.parquet as pq

URL = 'https://data.source.coop/tge-labs/aef/v1/annual/aef_index.parquet'
lon, lat, out = float(sys.argv[1]), float(sys.argv[2]), sys.argv[3]
t0 = time.time()
f = fsspec.open(URL, block_size=4 * 1024 * 1024).open()
pf = pq.ParquetFile(f)
md = pf.metadata
print('rows', md.num_rows, 'row groups', md.num_row_groups, 'in', round(time.time() - t0, 1), 's', flush=True)
print('columns', pf.schema_arrow.names, flush=True)
if len(sys.argv) > 4 and sys.argv[4] == 'schema':
    for i in range(min(3, md.num_row_groups)):
        rg = md.row_group(i)
        print('rg', i, 'rows', rg.num_rows, [(rg.column(j).path_in_schema, rg.column(j).total_compressed_size, str(rg.column(j).statistics.min)[:30] if rg.column(j).statistics and rg.column(j).statistics.has_min_max else None, str(rg.column(j).statistics.max)[:30] if rg.column(j).statistics and rg.column(j).statistics.has_min_max else None) for j in range(rg.num_columns)], flush=True)
    sys.exit(0)
t = pf.read(columns=['path', 'year', 'utm_zone', 'wgs84_west', 'wgs84_south', 'wgs84_east', 'wgs84_north']).to_pydict()
print('columns read in', round(time.time() - t0, 1), 's', flush=True)
found = {}
for i in range(len(t['path'])):
    if t['wgs84_west'][i] <= lon <= t['wgs84_east'][i] and t['wgs84_south'][i] <= lat <= t['wgs84_north'][i]:
        url = t['path'][i].replace('s3://us-west-2.opendata.source.coop/', 'https://data.source.coop/')
        found.setdefault(str(t['year'][i]), []).append({'zone': t['utm_zone'][i], 'url': url})
for y in sorted(found): print(y, found[y], flush=True)
json.dump(found, open(out, 'w', encoding='utf-8'), indent=1)
