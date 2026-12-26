#!/bin/sh
# 從 jf open 粉圓（Huninn，OFL 授權）抽出遊戲用到的字，字型檔就很小。用法：sh tools/font.sh Huninn-Regular.ttf
cat index.html src/*.js | pyftsubset "$1" --text-file=/dev/stdin --unicodes=U+20-7E --flavor=woff2 --layout-features='*' --output-file=src/huninn.woff2
