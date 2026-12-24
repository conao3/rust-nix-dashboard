/-! Model of `parse_gc_roots` in `src-tauri/src/nix/store.rs`. -/

namespace ParseGcRoots

def arrow : List Char := [' ', '-', '>', ' ']

/-- `line.rsplit_once(" -> ")`. -/
def rsplitOnce : List Char → Option (List Char × List Char)
  | [] => none
  | c :: rest =>
    match rsplitOnce rest with
    | some (root, path) => some (c :: root, path)
    | none => if arrow.isPrefixOf (c :: rest) then some ([], rest.drop 3) else none

theorem rsplitOnce_none (path : List Char) (h : ' ' ∉ path) : rsplitOnce path = none := by
  induction path with
  | nil => rfl
  | cons c rest ih =>
    simp only [List.mem_cons, not_or] at h
    simp [rsplitOnce, ih h.2, arrow, List.isPrefixOf, h.1]

theorem rsplitOnce_arrow (path : List Char) (h : ' ' ∉ path) :
    rsplitOnce (arrow ++ path) = some ([], path) := by
  have none := rsplitOnce_none path h
  have noPrefix : ¬['-', '>', ' '] <+: path := fun hp => h (hp.subset (by simp))
  simp [arrow, rsplitOnce, List.isPrefixOf, none, noPrefix]

/--
A store path holds no space, so the split finds the target even when the name of
the root contains the delimiter.
-/
theorem rsplitOnce_root (root path : List Char) (h : ' ' ∉ path) :
    rsplitOnce (root ++ arrow ++ path) = some (root, path) := by
  induction root with
  | nil => exact rsplitOnce_arrow path h
  | cons c rest ih =>
    simp only [List.append_assoc] at ih
    simp [rsplitOnce, ih]

structure Summary where
  total : Nat := 0
  ignored : Nat := 0
  counts : String → Nat := fun _ => 0

/-- One line, where `category` is `none` for a line that is not a valid root. -/
def step (summary : Summary) (category : Option String) : Summary :=
  match category with
  | none => { summary with ignored := summary.ignored + 1 }
  | some name =>
    { summary with
      total := summary.total + 1
      counts := fun other => summary.counts other + if other = name then 1 else 0 }

def parse (lines : List (Option String)) : Summary := lines.foldl step {}

theorem foldl_step (lines : List (Option String)) (start : Summary) :
    (lines.foldl step start).total + (lines.foldl step start).ignored =
      start.total + start.ignored + lines.length ∧
    ∀ name, (lines.foldl step start).counts name =
      start.counts name + lines.count (some name) := by
  induction lines generalizing start with
  | nil => simp
  | cons line rest ih =>
    obtain ⟨sum, counts⟩ := ih (step start line)
    refine ⟨?_, fun name => ?_⟩
    . rw [List.foldl_cons, sum]
      cases line <;> simp [step] <;> omega
    . rw [List.foldl_cons, counts]
      cases line with
      | none => simp [step]
      | some category =>
        by_cases h : name = category
        . subst h; simp [step]; omega
        . have : category ≠ name := fun e => h e.symm
          simp [step, h, this]

/-- Every line is either counted as a root or reported as ignored. -/
theorem parse_partitions (lines : List (Option String)) :
    (parse lines).total + (parse lines).ignored = lines.length := by
  simpa [parse] using (foldl_step lines {}).1

/-- The count of a category is the number of its lines. -/
theorem parse_counts (lines : List (Option String)) (name : String) :
    (parse lines).counts name = lines.count (some name) := by
  simpa [parse] using (foldl_step lines {}).2 name

end ParseGcRoots
