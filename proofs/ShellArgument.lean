/-! Model of `shellArgument` in `src/lib/inspection.ts`. -/

namespace ShellArgument

/-- Closes the quotes, adds an escaped quote and opens the quotes again. -/
def escape : List Char → List Char
  | [] => []
  | '\'' :: rest => '\'' :: '\\' :: '\'' :: '\'' :: escape rest
  | c :: rest => c :: escape rest

def shellArgument (value : List Char) : List Char :=
  '\'' :: escape value ++ ['\'']

/--
How a POSIX shell reads one word. `none` stands for input that is not a single
word of quoted text and escaped quotes, such as an unquoted special character.
-/
def read : (quoted : Bool) → List Char → Option (List Char)
  | true, [] => none
  | true, '\'' :: rest => read false rest
  | true, c :: rest => (read true rest).map (fun word => c :: word)
  | false, [] => some []
  | false, '\'' :: rest => read true rest
  | false, '\\' :: '\'' :: rest => (read false rest).map (fun word => '\'' :: word)
  | false, _ :: _ => none

theorem read_escape (value : List Char) : read true (escape value ++ ['\'']) = some value := by
  fun_induction escape value with
  | case1 => simp [read]
  | case2 rest ih => simp [read, ih]
  | case3 c rest hc ih => simp [read, ih]

/-- The shell reads every value back as one unchanged argument. -/
theorem shellArgument_roundtrip (value : List Char) :
    read false (shellArgument value) = some value := by
  simp [shellArgument, read, read_escape]

end ShellArgument
