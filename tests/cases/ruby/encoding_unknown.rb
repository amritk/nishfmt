# coding: foo
module Greeting
    def self.hello( name )
      puts "hello, #{ name }"
      return name.upcase()
    end
end
puts Greeting.hello( "a" )
