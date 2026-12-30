# Runs one tests/cases/ruby/win-<name>/ case, a Ruby project only Windows
# paths or line endings exercise. Sourced by tests/run.sh, which checks
# nishfmt on it, and by tools/ruby/genwin.sh, which writes its references
# from RuboCop, so that both run the same command in the same directory.
#
# A case's `args` file holds the working directory below the copy on its
# first line and one argument on each line after it. In both, `$PROJ` stands
# for the copy's path (C:/...), and `$LOWER` for that path in lower case. With
# a `drive` file, the copy is a drive's root (subst), and `$PROJ` is `X:`.
# Every other file is the project's, but for the references: <f>.expected is
# what <f> must become (a file without one must not change), and `status` the
# exit status.

# winproj_run <case dir> <scratch dir> <command>...: copies the case to
# <scratch dir>/p and runs the command there with the case's arguments. Its
# exit status is left in winproj_st, its output in <scratch dir>/log.
winproj_run() {
  local dir=$1 scratch=$2 cwd a proj lower
  shift 2
  rm -rf "$scratch/p" && mkdir -p "$scratch/p"
  (cd "$dir" && tar cf - --exclude='*.expected' --exclude=./status --exclude=./args --exclude=./drive .) |
    (cd "$scratch/p" && tar xf -)
  proj=$(cygpath -m -l "$scratch/p")
  if [ -f "$dir/drive" ]; then
    MSYS2_ARG_CONV_EXCL='*' subst.exe X: "$(cygpath -w "$proj")"
    proj=X:
  fi
  lower=$(printf '%s' "$proj" | tr 'A-Z' 'a-z')
  local args=()
  while IFS= read -r a || [ -n "$a" ]; do
    a=${a//\$PROJ/$proj}
    args+=("${a//\$LOWER/$lower}")
  done < "$dir/args"
  cwd=${args[0]}
  case $cwd in ?:*) ;; *) cwd=$proj/$cwd ;; esac
  winproj_st=0
  # MSYS rewrites arguments that look like POSIX paths: these are Windows'.
  (cd "$cwd" && MSYS2_ARG_CONV_EXCL='*' "$@" "${args[@]:1}") > "$scratch/log" 2>&1 || winproj_st=$?
  if [ -f "$dir/drive" ]; then
    MSYS2_ARG_CONV_EXCL='*' subst.exe X: /D
  fi
}
