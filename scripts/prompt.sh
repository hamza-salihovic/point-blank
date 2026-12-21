# shellcheck shell=sh
# shellcheck disable=SC2034
# Callers read VALUE and VALUE_SOURCE after ask_value, so ShellCheck cannot see
# their use.
# Interactive setup prompts. Source after scripts/lib.sh, do not execute.
# Prompts and messages go to stderr. _prompt_* variables are reserved.
# Define validate KIND KEY VALUE to check typed input, recommended text
# defaults, and generated secrets. Return 0 to accept. On rejection, print
# the reason to stderr without including secrets.

# ---------------------------------------------------------------------------
# Reading input
# ---------------------------------------------------------------------------

# read_line VAR
# Reads one line from stdin into VAR, keeping spaces and backslashes.
# Returns 1 on EOF or a read error. An invalid VAR exits with 1.
read_line() {
	_check_var_name "$1" 'variable name'
	# Read into a scratch variable: "IFS= read -r IFS" would lose the value.
	_prompt_rl=''
	IFS= read -r _prompt_rl
	_prompt_rl_status=$?
	eval "$1=\$_prompt_rl"
	_prompt_rl=''
	return "$_prompt_rl_status"
}

# _read_masked VAR PROMPT
# Prints PROMPT and reads one visible line into VAR. On a terminal (stdin and
# stderr), it then erases PROMPT and the input, leaving the cursor on the
# cleared line, so callers can print their own replacement label. Without a
# terminal, it behaves like a plain prompt and read. Returns 1 on EOF, a read
# error, or an unknown terminal width (then nothing is read). An invalid VAR
# exits with 1.
_read_masked() {
	_check_var_name "$1" 'variable name'
	if ! [ -t 0 ] || ! [ -t 2 ]; then
		printf '%s' "$2" >&2
		read_line "$1"
		return
	fi
	_prompt_cols=$(stty size 2>/dev/null | cut -d ' ' -f 2)
	case $_prompt_cols in
		'' | 0 | *[!0-9]*)
			warn "cannot read the terminal width, so the input cannot be hidden"
			return 1
			;;
	esac
	printf '%s' "$2" >&2
	read_line "$1"
	_prompt_status=$?
	# Screen columns used: tabs expanded, each byte counted as one column.
	# Exact for ASCII. For other characters it overestimates, so the erase
	# may also clear a line above, but never leaves input visible.
	_prompt_width=$(eval "printf '%s%s' \"\$2\" \"\$$1\"" \
		| LC_ALL=C expand | LC_ALL=C wc -c | tr -dc '0-9')
	_prompt_rows=$(((_prompt_width + _prompt_cols - 1) / _prompt_cols))
	[ "$_prompt_rows" -ge 1 ] || _prompt_rows=1
	# On EOF the cursor is still on the input line; move to the next one.
	[ "$_prompt_status" -eq 0 ] || printf '\n' >&2
	# Clear row by row: "\033[J" from the top row can push the secret into
	# the scrollback of some terminals (tmux).
	while [ "$_prompt_rows" -gt 0 ]; do
		printf '\033[1A\r\033[2K' >&2
		_prompt_rows=$((_prompt_rows - 1))
	done
	if [ "$_prompt_status" -ne 0 ]; then
		eval "$1="
		printf '%s\n' "$2" >&2
		return "$_prompt_status"
	fi
	return 0
}

# read_secret VAR PROMPT
# Prints PROMPT and reads one visible line into VAR, so typos can be seen.
# On a terminal (stdin and stderr), it then erases PROMPT and the input and
# prints PROMPT followed by "(hidden)". PROMPT must be one line printed at
# the start of a line. Returns 1 on EOF, a read error, or an unknown terminal
# width (then nothing is read). An invalid VAR exits with 1.
read_secret() {
	_check_var_name "$1" 'variable name'
	if ! [ -t 0 ] || ! [ -t 2 ]; then
		printf '%s' "$2" >&2
		read_line "$1"
		return
	fi
	_read_masked "$1" "$2" || return $?
	printf '%s(hidden)\n' "$2" >&2
}

# ---------------------------------------------------------------------------
# Confirmations
# ---------------------------------------------------------------------------

# _prompt_ask PROMPT FORCED
# With FORCE=1, sets _prompt_answer to FORCED and returns 0. Otherwise
# needs terminal stdin and stdout (warns and returns 1 without), prints
# PROMPT and reads into _prompt_answer. Returns 1 on EOF or a read error.
_prompt_ask() {
	if [ "${FORCE:-}" = 1 ]; then
		_prompt_answer=$2
		return 0
	fi
	if ! is_interactive; then
		warn "Refusing without a terminal; run with FORCE=1"
		return 1
	fi
	printf '%s' "$1" >&2
	read_line _prompt_answer
}

# ask_confirm QUESTION
# Asks QUESTION [y/N]. Returns 0 for 'y' or 'yes' in any letter case, else 1.
# FORCE=1 returns 0 without asking. Without a terminal it warns and returns 1.
ask_confirm() {
	_prompt_ask "$1 [y/N] " y || return 1
	case $_prompt_answer in
		[yY] | [yY][eE][sS]) return 0 ;;
		*) return 1 ;;
	esac
}

# ask_continue MESSAGE [WORD]
# Prints MESSAGE, then asks the user to type WORD (default 'continue').
# Returns 0 for exactly WORD, else 1. FORCE=1 returns 0 without asking.
# Without a terminal it warns and returns 1.
ask_continue() {
	_prompt_word=${2:-continue}
	printf '%s\n' "$1" >&2
	_prompt_ask "Type '$_prompt_word' to go on: " "$_prompt_word" || return 1
	[ "$_prompt_answer" = "$_prompt_word" ]
}

# ---------------------------------------------------------------------------
# Value menu
# ---------------------------------------------------------------------------

# ask_value KEY DESCRIPTION RECOMMENDED KIND [NOTE]
# Prints "KEY - DESCRIPTION", optional NOTE, and one input prompt for KIND:
#   secret           Enter generates 64 random hex digits; typed input is
#                    visible while typing, then erased on terminals.
#   provided-secret  Type a value; Enter has no default and re-prompts; typed
#                    input is visible while typing, then erased on terminals.
#   text             Enter accepts RECOMMENDED when present, shown as
#                    "(default: ...)"; otherwise type a value.
# Any nonempty input is taken directly as the custom value (there is no
# separate type option). Ctrl-C and Ctrl-D abort; EOF returns 1. Empty input
# without a default warns and re-prompts. Invalid input prints validate's
# reason and re-prompts.
# Clears VALUE and VALUE_SOURCE on entry. Returns 0 with VALUE set and
# VALUE_SOURCE set to generated, default or typed, or 1 on abort or failure.
# An invalid KIND exits with 1.
ask_value() {
	_prompt_key=$1
	_prompt_kind=$4
	VALUE=''
	VALUE_SOURCE=''
	_prompt_has_default=0
	_prompt_can_generate=0
	case $_prompt_kind in
		secret) _prompt_can_generate=1 ;;
		provided-secret) ;;
		text)
			if [ -n "$3" ]; then
				_prompt_has_default=1
			fi
			;;
		*) die "ask_value: invalid KIND: '$_prompt_kind'" ;;
	esac
	printf '%s - %s' "$1" "$2" >&2
	if [ "$_prompt_has_default" -eq 1 ]; then
		printf ' (default: %s)' "$3" >&2
	fi
	printf '\n' >&2
	if [ -n "${5:-}" ]; then
		printf '%s\n' "$5" >&2
	fi
	case $_prompt_kind in
		secret)
			printf '[ENTER]=generate | type=secret | [CTRL+C/D]=abort\n' >&2
			;;
		provided-secret)
			printf 'type=secret (hidden) | [CTRL+C/D]=abort\n' >&2
			;;
		text)
			if [ "$_prompt_has_default" -eq 1 ]; then
				printf '[ENTER]=default | type=value | [CTRL+C/D]=abort\n' >&2
			else
				printf 'type=value | [CTRL+C/D]=abort\n' >&2
			fi
			;;
	esac

	_prompt_secret=0
	case $_prompt_kind in
		secret | provided-secret) _prompt_secret=1 ;;
	esac
	while :; do
		if [ "$_prompt_secret" -eq 1 ]; then
			if ! _read_masked _prompt_answer "$_prompt_key: "; then
				_prompt_answer=''
				return 1
			fi
			if [ -t 0 ] && [ -t 2 ]; then
				if [ -z "$_prompt_answer" ]; then
					if [ "$_prompt_can_generate" -eq 1 ]; then
						printf '%s: (generate)\n' "$_prompt_key" >&2
					else
						printf '%s: (empty)\n' "$_prompt_key" >&2
					fi
				else
					printf '%s: (hidden)\n' "$_prompt_key" >&2
				fi
			fi
		else
			printf '%s: ' "$_prompt_key" >&2
			read_line _prompt_answer || return 1
		fi

		if [ -z "$_prompt_answer" ]; then
			if [ "$_prompt_can_generate" -eq 1 ]; then
				VALUE=$(random_hex 32) || return 1
				if ! validate secret "$_prompt_key" "$VALUE"; then
					VALUE=''
					return 1
				fi
				VALUE_SOURCE=generated
				return 0
			fi
			if [ "$_prompt_has_default" -eq 1 ]; then
				if validate "$_prompt_kind" "$_prompt_key" "$3"; then
					VALUE=$3
					VALUE_SOURCE=default
					return 0
				fi
				_prompt_has_default=0
				continue
			fi
			warn "No default for $_prompt_key; type a value"
			continue
		fi

		if validate "$_prompt_kind" "$_prompt_key" "$_prompt_answer"; then
			VALUE=$_prompt_answer
			VALUE_SOURCE=typed
			_prompt_answer=''
			return 0
		fi
		_prompt_answer=''
	done
}
