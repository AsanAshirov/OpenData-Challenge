#!/bin/sh
# retry of the years whose read broke, and the two end years at 20 m for a sharper change map
cd "$(dirname "$0")/.."
get() { for try in 1 2 3; do python -I -X utf8 -u pipeline/aef_city.py "$1" "https://data.source.coop/tge-labs/aef/v1/annual/$1/42N/$2-0000008192-0000000000.tiff" "$3" "$4" 2>&1 | tail -1 | sed "s/^/$1 at $4 m, try $try: /"; [ -f "$3/emb_$1.npy" ] && break; done; }
get 2021 xuq3c6suylqrchy27 pipeline/out/aef_city 40 & get 2019 xoxnmqumbvpu71req pipeline/out/aef_city 40 & get 2023 xfmopnwikkaiz1foh pipeline/out/aef_city 40 & wait
echo YEARS_40M_DONE
get 2017 x6mlffu2ejom0tph7 pipeline/out/aef_city20 20 & get 2025 xhk3iju0w4i3t4fn7 pipeline/out/aef_city20 20 & wait
echo ALL_DONE
