items.each_slice(2, &cb) { |a| puts( a ) }
super_call(&cb) do |a|
  puts( a )
end

def run(&blk)
  yield( &cb )
  yield 1, &cb
  blk
end
