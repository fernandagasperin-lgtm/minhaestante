#!/usr/bin/env bash
# Publica o site no GitHub Pages: gera o build e envia a pasta dist para a branch gh-pages.
set -euo pipefail
npm run build
cp dist/index.html dist/404.html   # rotas internas (ex.: /obra/123) abrem o site em vez de erro
touch dist/.nojekyll
# Quem está com o site aberto ainda usa os arquivos da versão anterior: eles ficam por mais uma publicação.
ls dist/assets > dist/versao.txt
git fetch -q "$(git remote get-url origin)" gh-pages
antes=$(git show FETCH_HEAD:versao.txt 2>/dev/null || git ls-tree --name-only FETCH_HEAD:assets)
for f in $antes; do
  [ -e "dist/assets/$f" ] || git show "FETCH_HEAD:assets/$f" > "dist/assets/$f"
done
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="coale" -c user.email="noreply@github.com" commit -q -m "Publicar site"
git push -f "$(git -C .. remote get-url origin)" gh-pages
rm -rf .git
