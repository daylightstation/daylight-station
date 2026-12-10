#!/usr/bin/env bash
# Render a tree of example configuration into a working data folder.
#
#   tools/config/render-examples.sh <template-dir> <output-dir> <values-file>
#
# Copies every file under <template-dir> to the same path under <output-dir>.
# A file named <name>.example.<ext> is written as <name>.<ext>, and every
# {{VARIABLE}} in it is replaced with the value of VARIABLE from
# <values-file>. Other files are copied as they are.
#
# <values-file> holds one VARIABLE=value per line. Blank lines and lines
# starting with # are ignored. Values are used literally (no quoting needed).
#
# Fails, writing nothing, if <output-dir> already holds files, and fails if a
# {{VARIABLE}} has no value in <values-file>.
set -euo pipefail

if [ $# -ne 3 ]; then
  sed -n '2,15p' "$0" >&2
  exit 2
fi
src=${1%/}
out=${2%/}
values=$3

[ -d "$src" ] || { echo "no template folder: $src" >&2; exit 1; }
[ -f "$values" ] || { echo "no values file: $values" >&2; exit 1; }
if [ -d "$out" ] && [ -n "$(ls -A "$out")" ]; then
  echo "output folder is not empty: $out" >&2
  exit 1
fi

# Validate the values file once. Lookups read it again per variable, which
# keeps this script working on bash 3.2 (macOS) without associative arrays.
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|'#'*) continue ;; esac
  key=${line%%=*}
  [[ "$key" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "bad variable name in $values: $key" >&2; exit 1; }
done < "$values"

# Prints the value of $1 and succeeds, or fails when the file does not set it.
value_of() {
  local line
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in "$1="*) printf '%s' "${line#*=}"; return 0 ;; esac
  done < "$values"
  return 1
}

# Render into a staging folder first, so a failure writes nothing.
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

missing=()
while IFS= read -r -d '' file; do
  rel=${file#"$src"/}
  name=$(basename "$rel")
  dir=$(dirname "$rel")
  mkdir -p "$stage/$dir"
  if [[ "$name" == *.example.* ]]; then
    target="$stage/$dir/${name/.example./.}"
    content=$(<"$file")
    while [[ "$content" =~ \{\{([A-Z][A-Z0-9_]*)\}\} ]]; do
      var=${BASH_REMATCH[1]}
      if val=$(value_of "$var"); then
        content=${content//\{\{$var\}\}/$val}
      else
        missing+=("$var ($rel)")
        content=${content//\{\{$var\}\}/__MISSING_${var}__}
      fi
    done
    printf '%s\n' "$content" > "$target"
  else
    cp "$file" "$stage/$rel"
  fi
done < <(find "$src" -type f ! -name '.*' -print0)  # skips .DS_Store, ._* metadata

if [ ${#missing[@]} -gt 0 ]; then
  echo "no value for:" >&2
  printf '  %s\n' "${missing[@]}" | sort -u >&2
  exit 1
fi

mkdir -p "$out"
cp -R "$stage/." "$out/"
echo "rendered $(find "$stage" -type f | wc -l | tr -d ' ') files into $out"
