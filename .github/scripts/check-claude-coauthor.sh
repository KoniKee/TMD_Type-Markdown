#!/usr/bin/env bash
set -euo pipefail

# Reject commits that would credit Claude/Anthropic as a contributor:
#   1. Co-author trailers (Co-Authored-By: etc.) mentioning claude or anthropic
#   2. Author/committer emails containing anthropic.com
# Ordinary commit body text mentioning Claude/Anthropic is allowed.

COAUTHOR_RE='^[[:space:]]*co[-_ ]?author(ed)?([-_ ]?by)?[[:space:]]*:'
SENSITIVE_RE='(^|[^[:alnum:]_])(claude|anthropic)($|[^[:alnum:]_])'
ZERO_SHA='0000000000000000000000000000000000000000'

resolve_commit() {
  local ref="${1:-}"
  [ -n "$ref" ] || return 1
  git rev-parse --verify --quiet "${ref}^{commit}" 2>/dev/null
}

mode=""
rev_args=()

# Explicit overrides (handy for local verification): BASE_SHA / HEAD_SHA.
if [ -n "${BASE_SHA:-}" ] && [ -n "${HEAD_SHA:-}" ]; then
  base="$(resolve_commit "$BASE_SHA" || true)"
  head="$(resolve_commit "$HEAD_SHA" || true)"
  if [ -n "$base" ] && [ -n "$head" ]; then
    rev_args=("$base..$head")
    mode="explicit range ${base}..${head}"
  fi
fi

if [ -z "$mode" ]; then
  case "${EVENT_NAME:-${GITHUB_EVENT_NAME:-}}" in
    pull_request)
      base="$(resolve_commit "${PR_BASE_SHA:-}" || true)"
      head="$(resolve_commit "${PR_HEAD_SHA:-HEAD}" || true)"
      if [ -n "$base" ] && [ -n "$head" ]; then
        rev_args=("$base..$head")
        mode="PR range ${base}..${head}"
      elif [ -n "$head" ]; then
        rev_args=("$head")
        mode="PR fallback full history of ${head}"
      fi
      ;;
    push)
      before="${PUSH_BEFORE_SHA:-}"
      after_raw="${PUSH_AFTER_SHA:-HEAD}"
      if [ "$after_raw" = "$ZERO_SHA" ]; then
        echo "PASS: branch deletion or empty push; no commits to check."
        exit 0
      fi
      after="$(resolve_commit "$after_raw" || true)"
      if [ "$before" = "$ZERO_SHA" ]; then
        before=""
      fi
      if [ -n "$before" ]; then
        before="$(resolve_commit "$before" || true)"
      fi
      if [ -n "$before" ] && [ -n "$after" ]; then
        rev_args=("$before..$after")
        mode="push range ${before}..${after}"
      elif [ -n "$after" ]; then
        rev_args=("$after")
        mode="push fallback full history of ${after}"
      fi
      ;;
  esac
fi

if [ -z "$mode" ]; then
  if resolve_commit HEAD >/dev/null; then
    rev_args=("HEAD")
    mode="fallback full history of HEAD"
  else
    echo "PASS: no commits to check."
    exit 0
  fi
fi

mapfile -t commits < <(git rev-list "${rev_args[@]}")
echo "Checking ${#commits[@]} commit(s) ($mode) for Claude/Anthropic co-author trailers and anthropic.com emails..."

offending_commits=0
violation_count=0

for sha in "${commits[@]}"; do
  an="$(git show -s --format='%an' "$sha")"
  ae="$(git show -s --format='%ae' "$sha")"
  cn="$(git show -s --format='%cn' "$sha")"
  ce="$(git show -s --format='%ce' "$sha")"
  message="$(git show -s --format='%B' "$sha")"

  details=()

  if [[ "${ae,,}" == *anthropic.com* ]]; then
    details+=("author email contains anthropic.com: ${an} <${ae}>")
  fi
  if [[ "${ce,,}" == *anthropic.com* ]]; then
    details+=("committer email contains anthropic.com: ${cn} <${ce}>")
  fi

  line_no=0
  while IFS= read -r line; do
    line_no=$((line_no + 1))
    lower="${line,,}"
    if [[ "$lower" =~ $COAUTHOR_RE ]] && [[ "$lower" =~ $SENSITIVE_RE ]]; then
      details+=("co-author trailer at line ${line_no}: ${line}")
    fi
  done <<< "$message"

  if [ "${#details[@]}" -gt 0 ]; then
    offending_commits=$((offending_commits + 1))
    violation_count=$((violation_count + ${#details[@]}))
    echo ""
    echo "VIOLATION: commit ${sha}"
    echo "  author:    ${an} <${ae}>"
    echo "  committer: ${cn} <${ce}>"
    for detail in "${details[@]}"; do
      echo "  - ${detail}"
    done
  fi
done

if [ "$offending_commits" -gt 0 ]; then
  echo ""
  echo "::error title=Claude/Anthropic contributor attribution found::${offending_commits} commit(s) contain Claude/Anthropic co-author trailers or anthropic.com emails."
  echo "FAILED: ${offending_commits} offending commit(s), ${violation_count} violation(s)."
  echo "Fix hints:"
  echo "  1. Remove the whole Co-Authored-By: ... Claude/Anthropic line from each offending commit message (git rebase -i or git filter-repo)."
  echo "  2. If an author/committer email contains anthropic.com, replace it with the real contributor's email."
  echo "  3. Update affected tags and ask a maintainer to push the rewritten branch with --force-with-lease."
  exit 1
fi

echo "PASS: no Claude/Anthropic co-author trailers or anthropic.com author/committer emails in ${#commits[@]} commit(s)."
