#!/bin/bash
# Dois cliques aqui abrem o programa. Ele roda só neste Mac.
cd "$(dirname "$0")" || exit 1
clear
for node in "$(command -v node)" /usr/local/bin/node /opt/homebrew/bin/node; do
  [ -x "$node" ] && exec "$node" programa.mjs
done
echo "Falta o Node, que é o que faz este programa rodar."
echo "Baixe em https://nodejs.org, instale e dê dois cliques aqui de novo."
