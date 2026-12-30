# The proj-* cases as tools/ruby/genproj.sh runs them, and the win-* ones.
set -uo pipefail
out=$PWD/probe-out; root=$PWD
one() { # case file
  local c=$1 f=$2 w; w=$(mktemp -d); mkdir "$w/p"
  (cd "$c" && tar cf - --exclude='*.expected' --exclude='*.status' --exclude='*.err' --exclude='*.untouched' --exclude='*.mode' --exclude='*.inmode' .) | (cd "$w/p" && tar xf -)
  local o=$out/proj/${c##*/}/$f; mkdir -p "$(dirname "$o")"; local st=0
  (cd "$w/p" && ruby -S rubocop -a --cache false --format json "$f" > "$o.json" 2> "$o.stderr") || st=$?
  echo $st > "$o.status"
  if [ "$f" = . ]; then cp -r "$w/p" "$o.tree"; else cp "$w/p/$f" "$o.out"; fi
  rm -rf "$w"
}
n=0
for c in "$root"/tests/cases/ruby/proj-*; do
  if [ -f "$c/walk" ]; then one "$c" . & else
  while IFS= read -r f; do one "$c" "$f" & n=$((n+1)); [ $((n % 4)) -eq 0 ] && wait; done < "$c/sources"; fi
done
wait
bash tools/ruby/genwin.sh tests/cases/ruby/win-* || echo "genwin failed $?"
mkdir -p "$out/win" && cp -r tests/cases/ruby/win-* "$out/win/"
