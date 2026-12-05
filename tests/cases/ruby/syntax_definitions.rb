def build
  class Point < Struct
    attr_reader :x

  end
  module Helpers
      def self.help() = 1
  end
  Limit = [ 1,2 ]
  Pair, Rest = 1, 2
end

def configure(Mode: 1, level: 2)
  puts( level )
end
