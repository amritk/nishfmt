# frozen_string_literal: true

def bind(platform)
  case platform
  when *[
    # https://www.rfc-editor.org/rfc/rfc6056.txt
    # Appendix A. Survey of the Algorithms
    /freebsd/, /linux/, /netbsd/, /openbsd/, /solaris/,
    /darwin/, # the same as FreeBSD
  ] then
    1
  else
    2
  end
end

def call_it
  run(*[1, # one
        2])
end
