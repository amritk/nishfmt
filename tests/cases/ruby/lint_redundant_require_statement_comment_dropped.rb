# frozen_string_literal: true

require 'set' # we need sets
require( # the old way
  'enumerator' # loaded already
)
def build
  require 'fiber'   # for Fiber
  Set.new
end
