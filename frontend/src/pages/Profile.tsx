import { FortyTwoMessage } from "../components/FortyTwo";
import { useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import type { FriendData, PublicUser } from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";
import { usePageTitle } from "../hooks/usePageTitle";
import { fetchProfile } from "../hooks/profile";
import {
	acceptFriendRequest,
	blockUser,
	fetchFriends,
	removeFriend,
	sendFriendRequest,
	unblockUser,
} from "../hooks/friends";
import { ApiKeyCard } from "../components/ApiKeyCard";
import { EditProfile } from "../components/EditProfile";
import { MatchHistory, PlayerStats } from "../components/PlayerRecord";
import { Alert } from "../components/ui/Alert";
import { Button, type ButtonVariant } from "../components/ui/Button";
import { LoadingScreen } from "../components/ui/LoadingScreen";
import { PresenceDot } from "../components/ui/PresenceDot";
import { usePresence } from "../hooks/usePresence";
import { NotFound } from "./NotFound";

type Relation = "self" | "blocked" | "friend" | "incoming" | "outgoing" | "none";

type Lookup =
	| { kind: "loading" }
	| { kind: "missing" }
	| { kind: "error"; message: string }
	| { kind: "found"; user: PublicUser };

// No server event says when a friendship changes, so the open profile checks again this often
const FRIENDS_REFRESH_MS = 5000;

const relationLabel: Partial<Record<Relation, string>> =
{
	blocked: "Blocked",
	friend: "Friend",
	incoming: "Wants to be friends",
	outgoing: "Request sent",
};

const errorMessage = (error: unknown, fallback: string): string =>
	error instanceof Error ? error.message : fallback;

function relationWith(id: string, meId: string | undefined, data: FriendData | null): Relation
{
	if (meId === id)
		return "self";
	if (data === null)
		return "none";
	const has = (users: PublicUser[]) => users.some((user) => user.id === id);
	if (has(data.blocked))
		return "blocked";
	if (has(data.friends))
		return "friend";
	if (has(data.incoming))
		return "incoming";
	if (has(data.outgoing))
		return "outgoing";
	return "none";
}

const avatarClass =
	"flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-card border border-line " +
	"bg-surface-2 text-xl font-medium text-muted";

function ProfileAvatar({ src, name }: { src: string | null; name: string })
{
	if (src !== null && src !== "")
		return <img src={src} alt="" className={`${avatarClass} object-cover`} />;
	return (
		<span aria-hidden="true" className={avatarClass}>
			{name.slice(0, 2).toUpperCase()}
		</span>
	);
}

type ActionProps =
{
	relation: Exclude<Relation, "self">;
	targetId: string;
	busy: boolean;
	onCall: (call: () => Promise<void>) => void;
};

type RelationAction =
{
	label: string;
	variant: ButtonVariant;
	call: (id: string) => Promise<void>;
};

// What the viewer can do, by how they relate to the profile owner
const relationActions: Record<Exclude<Relation, "self">, RelationAction[]> =
{
	none: [
		{ label: "Add friend", variant: "primary", call: sendFriendRequest },
		{ label: "Block", variant: "ghost", call: blockUser },
	],
	outgoing: [
		{ label: "Cancel request", variant: "secondary", call: removeFriend },
		{ label: "Block", variant: "ghost", call: blockUser },
	],
	incoming: [
		{ label: "Accept request", variant: "primary", call: acceptFriendRequest },
		{ label: "Decline", variant: "secondary", call: removeFriend },
		{ label: "Block", variant: "ghost", call: blockUser },
	],
	friend: [
		{ label: "Remove friend", variant: "secondary", call: removeFriend },
		{ label: "Block", variant: "ghost", call: blockUser },
	],
	blocked: [
		{ label: "Unblock", variant: "secondary", call: unblockUser },
	],
};

function ProfileActions({ relation, targetId, busy, onCall }: ActionProps)
{
	return relationActions[relation].map(({ label, variant, call }) => (
		<Button key={label} variant={variant} disabled={busy} onClick={() => onCall(() => call(targetId))}>
			{label}
		</Button>
	));
}

// The handle is a username or a user id. Keyed by it, so switching profiles starts from a clean load instead of the previous one
export function Profile()
{
	const { handle } = useParams<{ handle: string }>();
	return <ProfileView key={handle} handle={handle} />;
}

function ProfileView({ handle }: { handle: string | undefined })
{
	const { user: me } = useAuth();
	const { presence, revision, seed } = usePresence();
	const [lookup, setLookup] = useState<Lookup>(handle === undefined ? { kind: "missing" } : { kind: "loading" });
	const [friends, setFriends] = useState<FriendData | null>(null);
	const [friendsVersion, setFriendsVersion] = useState(0);
	// Separate, so a successful refresh clears its own error but not the reason an action failed
	const [loadError, setLoadError] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [editing, setEditing] = useState(false);
	// A slow response would otherwise be cancelled by the next poll, again and again
	const friendsLoading = useRef(false);
	// The loaded user counts too: right after a rename, the URL still has the old username for a moment
	const isOwnHandle = me !== null &&
		(handle === me.username || handle === me.id || (lookup.kind === "found" && lookup.user.id === me.id));

	usePageTitle(lookup.kind === "found" ? lookup.user.username : lookup.kind === "missing" ? "Not found" : "Profile");

	useEffect(() =>
	{
		if (handle === undefined)
			return;

		let active = true;
		fetchProfile(handle)
			.then((user) =>
			{
				if (!active)
					return;
				if (user)
					seed([user]);
				setLookup(user === null ? { kind: "missing" } : { kind: "found", user });
			})
			.catch((error: unknown) =>
			{
				if (active)
					setLookup((current) => current.kind === "found" ? current :
						{ kind: "error", message: errorMessage(error, "Could not load this profile.") });
			});

		return () =>
		{
			active = false;
		};
	}, [handle, revision, seed]);

	useEffect(() =>
	{
		if (handle === undefined || isOwnHandle)
			return;

		let active = true;
		friendsLoading.current = true;
		fetchFriends()
			.then((data) =>
			{
				if (!active)
					return;
				setFriends(data);
				setLoadError(null);
			})
			.catch((error: unknown) =>
			{
				if (active)
					setLoadError(errorMessage(error, "Friend actions are unavailable right now."));
			})
			.finally(() =>
			{
				if (active)
					friendsLoading.current = false;
			});

		return () =>
		{
			active = false;
		};
	}, [handle, isOwnHandle, friendsVersion]);

	useEffect(() =>
	{
		if (handle === undefined || isOwnHandle)
			return;

		const timer = setInterval(() =>
		{
			if (!document.hidden && !friendsLoading.current)
				setFriendsVersion((v) => v + 1);
		}, FRIENDS_REFRESH_MS);
		return () => clearInterval(timer);
	}, [handle, isOwnHandle]);

	async function onCall(call: () => Promise<void>)
	{
		setBusy(true);
		setActionError(null);
		try
		{
			try
			{
				await call();
			}
			catch (error: unknown)
			{
				setActionError(errorMessage(error, "That action failed."));
				// The button may have been stale, so pick up the current friendship before the next click
				setFriendsVersion((v) => v + 1);
				return;
			}
			try
			{
				setFriends(await fetchFriends());
				setLoadError(null);
			}
			catch
			{
				setLoadError("Action saved, but could not refresh friend status.");
			}
		}
		finally
		{
			setBusy(false);
		}
	}

	if (lookup.kind === "loading")
		return <LoadingScreen label="Loading profile…" />;

	if (lookup.kind === "missing")
		return <NotFound embedded />;

	if (lookup.kind === "error")
		return (
			<div className="h-full overflow-y-auto">
				<div className="mx-auto w-full max-w-3xl px-5 py-10">
					<Alert variant="error">{lookup.message}</Alert>
				</div>
			</div>
		);

	const profile = lookup.user;
	// Links by id survive a rename, but the address bar always shows the current username
	if (handle !== profile.username)
		return <Navigate to={`/profile/${profile.username}`} replace />;

	const relation = relationWith(profile.id, me?.id, friends);
	const label = relationLabel[relation];
	const snapshot = presence[profile.id];
	const shownError = actionError ?? loadError;

	return (
		<div className="h-full overflow-y-auto">
			<article className="mx-auto w-full max-w-3xl px-5 py-10">
				<div className="flex flex-wrap items-center gap-x-5 gap-y-4">
					<ProfileAvatar src={profile.avatarUrl} name={profile.username} />

					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-2">
							<h1 className="truncate font-display text-display text-ink">{profile.username}</h1>
							{label !== undefined && (
								<span className="rounded-control border border-line px-2 py-0.5 text-xs text-muted">{label}</span>
							)}
						</div>
						{snapshot && (
							<div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted">
								<PresenceDot status={snapshot.status} showLabel />
								{snapshot.status === "OFFLINE" && snapshot.lastOnline && (
									<span>Last online <time dateTime={snapshot.lastOnline}>{new Date(snapshot.lastOnline).toLocaleString()}</time></span>
								)}
							</div>
						)}
						<dl className="mt-2 space-y-0.5 text-xs">
							<div className="flex gap-2">
								<dt className="text-faint">User ID</dt>
								<dd className="truncate font-mono text-muted">{profile.id}</dd>
							</div>
							{relation === "self" && me !== null && (
								<div className="flex gap-2">
									<dt className="text-faint">Email</dt>
									<dd className="truncate font-mono text-muted">{me.email}</dd>
								</div>
							)}
						</dl>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{relation === "self" && !editing && (
							<Button variant="secondary" onClick={() => setEditing(true)}>Edit profile</Button>
						)}
						{friends !== null && relation !== "self" && (
							<>
								<ProfileActions relation={relation} targetId={profile.id} busy={busy} onCall={onCall} />
							</>
						)}
					</div>
				</div>

				{relation === "self" && <FortyTwoMessage />}
				{shownError !== null && (
					<div className="mt-4">
						<Alert variant="error">{shownError}</Alert>
					</div>
				)}

				{relation === "self" && me !== null && editing && (
					<EditProfile
						me={me}
						onAvatar={(avatarUrl) => setLookup({ kind: "found", user: { ...profile, avatarUrl } })}
						onSaved={({ username }) =>
						{
							// A new username also moves the page to its new URL, through the redirect above
							setLookup({ kind: "found", user: { ...profile, username } });
							setEditing(false);
						}}
						onClose={() => setEditing(false)}
					/>
				)}

				<PlayerStats userId={profile.id} />
				<MatchHistory userId={profile.id} />
				{relation === "self" && <ApiKeyCard />}
			</article>
		</div>
	);
}
