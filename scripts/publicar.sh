#!/usr/bin/env bash
# Publica o site no GitHub Pages: gera o build e envia a pasta dist para a branch gh-pages.
set -euo pipefail
npm run build
cp dist/index.html dist/404.html   # rotas internas (ex.: /obra/123) abrem o site em vez de erro
touch dist/.nojekyll
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="Estante" -c user.email="noreply@github.com" commit -q -m "Publicar site"
git push -f "$(git -C .. remote get-url origin)" gh-pages
rm -rf .git
