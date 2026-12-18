import { FortyTwoButton } from "./FortyTwo";
import { useFortyTwo } from "../hooks/useFortyTwo";
import { useRef, useState, type ChangeEvent, type SyntheticEvent } from "react";
import {
	AVATAR_MAX_BYTES,
	AVATAR_MIME_TYPES,
	updateProfileSchema,
	type AuthUser,
	type UpdateProfilePayload,
} from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";
import { uploadAvatar } from "../hooks/profile";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { FormField } from "./ui/FormField";

type FieldErrors = Partial<Record<keyof UpdateProfilePayload, string>>;

type EditProfileProps =
{
	me: AuthUser;
	onAvatar: (avatarUrl: string | null) => void;
	onSaved: (user: AuthUser) => void;
	onClose: () => void;
};

const AVATAR_HINT = `PNG, JPG or WEBP, up to ${AVATAR_MAX_BYTES / 1024 / 1024} MB. Saved as soon as you pick it.`;

const errorMessage = (error: unknown, fallback: string): string =>
	error instanceof Error ? error.message : fallback;

export function EditProfile({ me, onAvatar, onSaved, onClose }: EditProfileProps)
{
	const { updateProfile } = useAuth();
	const status = useFortyTwo();
	const [username, setUsername] = useState(me.username);
	const [email, setEmail] = useState(me.email);
	const [currentPassword, setCurrentPassword] = useState("");
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [error, setError] = useState<string | null>(null);
	const [avatarError, setAvatarError] = useState<string | null>(null);
	// One at a time, so neither answer can overwrite the other
	const [pending, setPending] = useState<"avatar" | "profile" | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	// Compared the way the server stores it, so another casing doesn't ask for the password
	const emailChanged = email.trim().toLowerCase() !== me.email;

	function clearError(field: keyof UpdateProfilePayload)
	{
		setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
		setError(null);
	}

	async function handleAvatar(event: ChangeEvent<HTMLInputElement>)
	{
		const file = event.target.files?.[0];
		// Without this, picking the same file again after an error would do nothing
		event.target.value = "";
		if (file === undefined)
			return;
		setAvatarError(null);
		if (!AVATAR_MIME_TYPES.some((type) => type === file.type))
		{
			setAvatarError("Pick a PNG, JPG or WEBP image.");
			return;
		}
		if (file.size > AVATAR_MAX_BYTES)
		{
			setAvatarError(`The image can be at most ${AVATAR_MAX_BYTES / 1024 / 1024} MB.`);
			return;
		}
		setPending("avatar");
		try
		{
			onAvatar((await uploadAvatar(file)).avatarUrl);
		}
		catch (caught: unknown)
		{
			setAvatarError(errorMessage(caught, "Could not upload the avatar."));
		}
		finally
		{
			setPending(null);
		}
	}

	async function handleSubmit(event: SyntheticEvent<HTMLFormElement>)
	{
		event.preventDefault();
		setError(null);
		const result = updateProfileSchema.safeParse({
			username,
			email,
			currentPassword: emailChanged ? currentPassword : undefined,
		});
		const errors: FieldErrors = {};
		for (const issue of result.error?.issues ?? [])
		{
			const field = issue.path[0];
			if (field === "username" || field === "email" || field === "currentPassword")
				errors[field] ??= issue.message;
		}
		if (emailChanged && currentPassword === "")
			errors.currentPassword = "Enter your current password to change your email";
		setFieldErrors(errors);
		if (!result.success || Object.keys(errors).length > 0)
			return;

		const changes: UpdateProfilePayload = {};
		if (result.data.username !== me.username)
			changes.username = result.data.username;
		if (emailChanged)
		{
			changes.email = result.data.email;
			changes.currentPassword = result.data.currentPassword;
		}
		if (Object.keys(changes).length === 0)
		{
			onClose();
			return;
		}

		setPending("profile");
		try
		{
			onSaved(await updateProfile(changes));
		}
		catch (caught: unknown)
		{
			setError(errorMessage(caught, "Could not save your profile."));
		}
		finally
		{
			setPending(null);
		}
	}

	return (
		<section aria-label="Edit profile" className="mt-8 rounded-card border border-line p-5">
			<div>
				<p className="mb-1.5 text-sm text-muted">Avatar</p>
				<input
					ref={fileInput}
					type="file"
					accept={AVATAR_MIME_TYPES.join(",")}
					onChange={handleAvatar}
					aria-label="Avatar image"
					className="hidden"
				/>
				<Button variant="secondary" size="sm" disabled={pending !== null} onClick={() => fileInput.current?.click()}>
					{pending === "avatar" ? "Uploading..." : "Upload image"}
				</Button>
				<p className="mt-1.5 text-xs text-faint">{AVATAR_HINT}</p>
				{avatarError !== null && <Alert variant="error" className="mt-2">{avatarError}</Alert>}
			</div>

			<form noValidate onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4">
				<FormField
					label="Username"
					autoComplete="username"
					value={username}
					onChange={(event) =>
					{
						setUsername(event.target.value);
						clearError("username");
					}}
					hint="3-20 characters: letters, numbers and underscores."
					error={fieldErrors.username}
				/>
				<FormField
					label="Email"
					readOnly={status?.passwordless}
					hint={status?.passwordless ? "Email supplied by 42." : undefined}
					type="email"
					autoComplete="email"
					value={email}
					onChange={(event) =>
					{
						setEmail(event.target.value);
						clearError("email");
					}}
					error={fieldErrors.email}
				/>
				{emailChanged && (
					<FormField
						label="Current password"
						type="password"
						autoComplete="current-password"
						value={currentPassword}
						onChange={(event) =>
						{
							setCurrentPassword(event.target.value);
							clearError("currentPassword");
						}}
						hint="Needed to change your email."
						error={fieldErrors.currentPassword}
					/>
				)}
				{error !== null && <Alert variant="error">{error}</Alert>}
				<div className="flex gap-2">
					<Button type="submit" disabled={pending !== null}>{pending === "profile" ? "Saving..." : "Save"}</Button>
					<Button variant="ghost" disabled={pending !== null} onClick={onClose}>Cancel</Button>
				</div>
			</form>
			{status?.linked && <p className="mt-4 text-sm text-muted">42 account linked</p>}
			{status?.canLink && status.origin === window.location.origin && <FortyTwoButton kind="link" />}
		</section>
	);
}
