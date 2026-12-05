# typed: strict

class Foo
    sig { returns(Integer) }
    attr_reader :bar

    sig { params(bar: Integer).returns(Integer) }
    attr_writer :bar

    sig { void }
    def baz
    end
end
