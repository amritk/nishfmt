def fwd
  g( ... )
end

def blk
  [ 1 ].each { h( & ) }
end

def rest
    h( * )
end

def kwrest
  h( ** )
end

g2( ... )
