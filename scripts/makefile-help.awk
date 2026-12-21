# Prints the help text for a Makefile: its documented targets, by section.
#
# Usage: make help
#        awk -f scripts/makefile-help.awk Makefile
#
# The Makefile is expected to mark:
#   # -- NAME -- #    a section header
#   ## Description    the help text, on the line(s) above a target
# Only the last '##' line before a target is shown.

# Section header: keep its name, printed later only if it has a documented target
/^# -- .+ -- #[ \t]*$/ {
	section = $0
	sub(/^# -- /, "", section)
	sub(/ -- #[ \t]*$/, "", section)
	section_printed = 0
	next
}

# Help comment: keep the text for the next target
/^## / {
	docs = substr($0, 4)
	next
}

# Documented target: print the section name once, then the target and its text.
# Names starting with '.' (like .env) do not match, so they stay hidden.
/^[a-zA-Z0-9_-]+:/ && docs != "" {
	if (section != "" && !section_printed) {
		printf "\n%s\n", section
		section_printed = 1
	}
	makeRule = $1
	sub(/:.*/, "", makeRule)
	printf " - %-15s %s\n", makeRule, docs
	docs = ""
	next
}

# Any other line
{
	docs = ""
}
