#!/bin/sh
# the years between 2017 and 2025, three at a time (the file names come from pipeline/aef_index.py)
cd "$(dirname "$0")/.."
get() { python -I -X utf8 -u pipeline/aef_city.py "$1" "https://data.source.coop/tge-labs/aef/v1/annual/$1/42N/$2-0000008192-0000000000.tiff" pipeline/out/aef_city 40 2>&1 | tail -1 | sed "s/^/$1: /"; }
get 2021 xuq3c6suylqrchy27 & get 2019 xoxnmqumbvpu71req & get 2023 xfmopnwikkaiz1foh & wait
get 2018 xhdicfsuq9d2wicc7 & get 2020 x8e7xa7266uk82sw0 & get 2022 x9bge8jz95j6em9jx & get 2024 xu28juhebqmh7hnvy & wait
echo ALL_YEARS_DONE
