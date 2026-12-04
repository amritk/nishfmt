o = Object.new
def o.to_ary() callcc {|k| @cont = k; [1,2,3]} end
