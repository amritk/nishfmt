# frozen_string_literal: true

def load(name)
  value = cache[name]
  unless value
    # not cached yet
    value = fetch(name)
  end
  value
end

def proxy(env)
  uri = env['HTTP_PROXY']
  if !uri # none set
    uri = env['CGI_HTTP_PROXY']
  end
  uri
end
