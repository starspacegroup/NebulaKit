<script lang="ts">
	import { formatDate as formatZonedDate } from '$lib/utils/timezone';
	import { alertDialog, confirmDialog } from '$lib/ui';
	import type { PageData } from './$types';
	import { can, PERMISSIONS, PERMISSION_LABELS, canEditPermissions } from '$lib/access/permissions';
	import { canImpersonate } from '$lib/access/impersonation';
	import { assignableBy, canActOn, canGrant, effectiveRole, type Role } from '$lib/access/roles';

	export let data: PageData;

	// While PII is masked the ids in this table are masks, so a mutation would
	// target a nonexistent row (404) and the "not yourself" comparison below
	// could never match. Acting on users therefore also requires reveal. The
	// server re-checks rank and permission on every request; this only decides
	// what to offer.
	$: actorRank = effectiveRole(data.user);

	const ROLE_LABELS: Record<Role, string> = {
		owner: 'Owner',
		superadmin: 'Superadmin',
		admin: 'Admin',
		user: 'User'
	};

	function rowRole(user: any): Role {
		return (user.effective_role ?? (user.is_admin ? 'admin' : 'user')) as Role;
	}

	// Why an action on this row is unavailable, said plainly; null when allowed.
	function blockedReason(user: any): string | null {
		if (!can(data.user, 'users-manage')) return 'You do not have permission to manage users';
		if (!data.piiRevealed) {
			return 'Reveal identifiers to act on users — the ids shown are masked';
		}
		if (user.id === data.user.id) return 'You cannot change your own role';
		if (!canActOn(actorRank, rowRole(user))) {
			return rowRole(user) === 'owner'
				? 'The owner cannot be changed from inside the site'
				: 'You can only act on people below your own role';
		}
		return null;
	}

	// Signing in as someone: the same pure rule the server applies. Null when allowed.
	function impersonateBlockedReason(user: any): string | null {
		const base = blockedReason(user);
		if (base) return base;
		const decision = canImpersonate(
			{ ...data.user, impersonating: Boolean(data.user.impersonator) },
			{ id: user.id, role: rowRole(user) }
		);
		return decision.ok ? null : (decision.reason ?? 'Not allowed');
	}

	async function impersonate(user: any) {
		const who = user.name || user.email;
		const ok = await confirmDialog({
			title: `Sign in as ${who}?`,
			description:
				'You will see the site as they do. A banner stays on screen until you stop, and both steps are written to the audit log.',
			confirmLabel: 'Sign in as them'
		});
		if (!ok) return;
		const response = await fetch(`/api/admin/users/${user.id}/impersonate`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: '{}'
		});
		if (response.ok) {
			const result = await response.json().catch(() => ({}));
			window.location.assign(result.redirectTo || '/');
			return;
		}
		const errorData = await response.json().catch(() => ({}));
		await alertDialog(errorData.message || 'Could not start impersonation');
	}

	// Promoting needs the right to hand out the admin role; demoting does not.
	function toggleBlocked(user: any): boolean {
		return blockedReason(user) !== null || (!user.is_admin && !canGrant(actorRank, 'admin'));
	}

	// Access dialog: role and, for admins, the areas they may open.
	let accessUser: any = null;
	let accessRole: Role = 'user';
	let accessPermissions: string[] = [];
	let accessError = '';
	let accessSaving = false;

	$: accessRoles = assignableBy(actorRank);
	$: permissionRule = canEditPermissions(actorRank, accessRole);

	function openAccess(user: any) {
		accessUser = user;
		accessRole = rowRole(user);
		accessPermissions = [...(user.permissions ?? [])];
		accessError = '';
	}

	function closeAccess() {
		accessUser = null;
		accessError = '';
	}

	async function saveAccess() {
		if (!accessUser) return;
		accessSaving = true;
		accessError = '';
		try {
			const body: Record<string, unknown> = { role: accessRole };
			if (accessRole === 'admin' && permissionRule.ok) body.permissions = accessPermissions;
			const response = await fetch(`/api/admin/users/${accessUser.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (response.ok) {
				const usersResponse = await fetch('/api/admin/users');
				if (usersResponse.ok) {
					const usersData = await usersResponse.json();
					users = usersData.users || [];
				}
				closeAccess();
			} else {
				const errorData = await response.json().catch(() => ({}));
				accessError = errorData.message || 'Failed to update access';
			}
		} catch {
			accessError = 'Failed to update access';
		} finally {
			accessSaving = false;
		}
	}

	let users = data.users || [];
	let searchQuery = '';
	let searchResults: any[] = [];
	let isSearching = false;
	let showInviteModal = false;
	let selectedUser: any = null;
	let inviteEmail = '';
	let errors: Record<string, string> = {};
	let searchTimeout: any = null;

	// Debounced search
	async function handleSearch() {
		if (searchTimeout) {
			clearTimeout(searchTimeout);
		}

		if (searchQuery.length < 2) {
			searchResults = [];
			return;
		}

		searchTimeout = setTimeout(async () => {
			isSearching = true;
			try {
				const response = await fetch(
					`/api/admin/users/search?q=${encodeURIComponent(searchQuery)}`
				);
				if (response.ok) {
					const data = await response.json();
					searchResults = data.users || [];
				}
			} catch (error) {
				console.error('Search failed:', error);
			} finally {
				isSearching = false;
			}
		}, 300);
	}

	function openInviteModal(user: any) {
		selectedUser = user;
		inviteEmail = '';
		errors = {};
		showInviteModal = true;
	}

	function closeInviteModal() {
		showInviteModal = false;
		selectedUser = null;
		inviteEmail = '';
		errors = {};
	}

	async function inviteUser() {
		errors = {};

		if (!inviteEmail || !inviteEmail.includes('@')) {
			errors.email = 'Valid email is required';
			return;
		}

		if (!selectedUser) {
			return;
		}

		try {
			const response = await fetch('/api/admin/users', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					githubLogin: selectedUser.login,
					email: inviteEmail
				})
			});

			if (response.ok) {
				const result = await response.json();
				// Reload users
				const usersResponse = await fetch('/api/admin/users');
				if (usersResponse.ok) {
					const usersData = await usersResponse.json();
					users = usersData.users || [];
				}
				closeInviteModal();
				searchQuery = '';
				searchResults = [];
			} else {
				const errorData = await response.json();
				errors.general = errorData.message || 'Failed to invite user';
			}
		} catch (error) {
			console.error('Invite failed:', error);
			errors.general = 'Failed to invite user';
		}
	}

	async function toggleAdmin(userId: string, currentStatus: boolean) {
		const ok = await confirmDialog({
			title: `${currentStatus ? 'Demote' : 'Promote'} this user?`,
			description: `Are you sure you want to ${currentStatus ? 'demote' : 'promote'} this user?`,
			confirmLabel: currentStatus ? 'Demote' : 'Promote'
		});
		if (!ok) return;

		try {
			const response = await fetch(`/api/admin/users/${userId}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ isAdmin: !currentStatus })
			});

			if (response.ok) {
				// Reload users
				const usersResponse = await fetch('/api/admin/users');
				if (usersResponse.ok) {
					const usersData = await usersResponse.json();
					users = usersData.users || [];
				}
			} else {
				const errorData = await response.json();
				void alertDialog(errorData.message || 'Failed to update user');
			}
		} catch (error) {
			console.error('Update failed:', error);
			void alertDialog('Failed to update user');
		}
	}

	async function deleteUser(userId: string, userName: string) {
		const ok = await confirmDialog({
			title: `Delete ${userName}?`,
			description: 'This action cannot be undone.',
			confirmLabel: 'Delete user',
			tone: 'danger'
		});
		if (!ok) return;

		try {
			const response = await fetch(`/api/admin/users/${userId}`, {
				method: 'DELETE'
			});

			if (response.ok) {
				// Reload users
				const usersResponse = await fetch('/api/admin/users');
				if (usersResponse.ok) {
					const usersData = await usersResponse.json();
					users = usersData.users || [];
				}
			} else {
				const errorData = await response.json();
				void alertDialog(errorData.message || 'Failed to delete user');
			}
		} catch (error) {
			console.error('Delete failed:', error);
			void alertDialog('Failed to delete user');
		}
	}

	function formatDate(dateString: string) {
		return formatZonedDate(dateString, data.timeZone);
	}
</script>

<div class="users-page">
	<header class="page-header">
		<h1>User Management</h1>
		<p class="page-description">Manage users and their admin permissions.</p>
	</header>

	<div class="search-section">
		<div class="search-box">
			<label for="github-search">Invite GitHub User</label>
			<div class="search-input-wrapper">
				<svg
					class="search-icon"
					fill="none"
					height="20"
					stroke="currentColor"
					stroke-width="2"
					viewBox="0 0 24 24"
					width="20"
				>
					<circle cx="11" cy="11" r="8" />
					<path d="m21 21-4.35-4.35" />
				</svg>
				<input
					id="github-search"
					type="text"
					bind:value={searchQuery}
					on:input={handleSearch}
					placeholder="Search GitHub username..."
					class="search-input"
				/>
				{#if isSearching}
					<span class="loading-indicator">Searching...</span>
				{/if}
			</div>
		</div>

		{#if searchResults.length > 0}
			<div class="search-results">
				{#each searchResults as result}
					<!-- While PII is masked the login shown here is a mask, and inviting
					     would submit that mask as the GitHub login. Reveal first. -->
					<button
						class="search-result-item"
						class:disabled={!data.piiRevealed}
						disabled={!data.piiRevealed}
						title={data.piiRevealed
							? `Invite ${result.login}`
							: 'Reveal identifiers before inviting — the login shown is masked'}
						on:click={() => openInviteModal(result)}
					>
						<img src={result.avatar_url} alt={result.login} class="avatar" />
						<div class="user-info">
							<span class="username">{result.login}</span>
							<span class="user-id">ID: {result.id}</span>
						</div>
						<svg
							class="plus-icon"
							fill="none"
							height="20"
							stroke="currentColor"
							stroke-width="2"
							viewBox="0 0 24 24"
							width="20"
						>
							<path d="M12 5v14m-7-7h14" />
						</svg>
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<div class="users-list">
		<h2>Registered Users ({users.length})</h2>

		{#if users.length === 0}
			<div class="empty-state">
				<svg
					fill="none"
					height="64"
					stroke="currentColor"
					stroke-width="1.5"
					viewBox="0 0 24 24"
					width="64"
				>
					<path
						d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 0a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
					/>
				</svg>
				<h3>No users yet</h3>
				<p>Invite users by searching for their GitHub username above.</p>
			</div>
		{:else}
			<div class="users-table">
				<table>
					<thead>
						<tr>
							<th>User</th>
							<th>GitHub</th>
							<th>Role</th>
							<th>Joined</th>
							<th>Actions</th>
						</tr>
					</thead>
					<tbody>
						{#each users as user}
							<tr>
								<td>
									<div class="user-cell">
										{#if user.github_avatar_url}
											<img src={user.github_avatar_url} alt={user.name || 'User'} class="avatar" />
										{:else}
											<div class="avatar-placeholder">
												{(user.name || user.email).charAt(0).toUpperCase()}
											</div>
										{/if}
										<span>{user.name || 'Pending'}</span>
									</div>
								</td>
								<td>
									{#if user.github_login}
										<a
											href="https://github.com/{user.github_login}"
											target="_blank"
											rel="noopener noreferrer"
											class="github-link"
										>
											@{user.github_login}
										</a>
									{:else}
										<span class="pending-status">Not connected</span>
									{/if}
								</td>
								<td>
									{#if rowRole(user) === 'user'}
										<span class="badge badge-user">User</span>
									{:else}
										<span class="badge badge-admin">{ROLE_LABELS[rowRole(user)]}</span>
									{/if}
									{#if rowRole(user) === 'admin' && user.permissions}
										<span class="perm-count"
											>{user.permissions.length} of {PERMISSIONS.length} areas</span
										>
									{/if}
								</td>
								<td>{formatDate(user.created_at)}</td>
								<td>
									<div class="actions">
										<button
											class="btn-icon"
											class:disabled={toggleBlocked(user)}
											disabled={toggleBlocked(user)}
											on:click={() => toggleAdmin(user.id, user.is_admin)}
											title={blockedReason(user) ??
												(toggleBlocked(user)
													? 'You cannot grant a role at or above your own'
													: user.is_admin
														? 'Demote from admin'
														: 'Promote to admin')}
											aria-label={user.is_admin ? 'Demote from admin' : 'Promote to admin'}
										>
											{#if user.is_admin}
												<svg
													fill="none"
													height="18"
													stroke="currentColor"
													stroke-width="2"
													viewBox="0 0 24 24"
													width="18"
												>
													<path d="M17 11l-5 5-5-5m5-7v12" />
												</svg>
											{:else}
												<svg
													fill="none"
													height="18"
													stroke="currentColor"
													stroke-width="2"
													viewBox="0 0 24 24"
													width="18"
												>
													<path d="M7 13l5-5 5 5m-5 7V8" />
												</svg>
											{/if}
										</button>
										<button
											class="btn-icon"
											class:disabled={blockedReason(user) !== null}
											disabled={blockedReason(user) !== null}
											on:click={() => openAccess(user)}
											title={blockedReason(user) ?? 'Manage role and access'}
											aria-label="Manage access for {user.name || user.email}"
										>
											<svg
												fill="none"
												height="18"
												stroke="currentColor"
												stroke-width="2"
												viewBox="0 0 24 24"
												width="18"
												aria-hidden="true"
											>
												<circle cx="12" cy="12" r="3" />
												<path
													d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
												/>
											</svg>
										</button>
										<button
											class="btn-icon"
											class:disabled={impersonateBlockedReason(user) !== null}
											disabled={impersonateBlockedReason(user) !== null}
											on:click={() => impersonate(user)}
											title={impersonateBlockedReason(user) ?? 'Sign in as this user'}
											aria-label="Sign in as {user.name || user.email}"
										>
											<svg
												fill="none"
												height="18"
												stroke="currentColor"
												stroke-width="2"
												viewBox="0 0 24 24"
												width="18"
												aria-hidden="true"
											>
												<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5m5 5H3" />
											</svg>
										</button>
										<button
											class="btn-icon btn-danger"
											class:disabled={blockedReason(user) !== null}
											disabled={blockedReason(user) !== null}
											on:click={() => deleteUser(user.id, user.name || user.email)}
											title={blockedReason(user) ?? 'Delete user'}
											aria-label="Delete user"
										>
											<svg
												fill="none"
												height="18"
												stroke="currentColor"
												stroke-width="2"
												viewBox="0 0 24 24"
												width="18"
											>
												<path
													d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
												/>
											</svg>
										</button>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

{#if accessUser}
	<!-- svelte-ignore a11y-click-events-have-key-events -->
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="modal-overlay" on:click={closeAccess}>
		<!-- svelte-ignore a11y-click-events-have-key-events -->
		<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
		<div
			class="modal"
			on:click|stopPropagation
			on:keydown={(e) => e.key === 'Escape' && closeAccess()}
			role="dialog"
			aria-modal="true"
			aria-labelledby="access-title"
			tabindex="-1"
		>
			<div class="modal-header">
				<h2 id="access-title">Access for {accessUser.name || accessUser.email}</h2>
				<button aria-label="Close" class="btn-close" on:click={closeAccess}>
					<svg
						fill="none"
						height="24"
						stroke="currentColor"
						stroke-width="2"
						viewBox="0 0 24 24"
						width="24"
						aria-hidden="true"
					>
						<path d="M18 6L6 18M6 6l12 12" />
					</svg>
				</button>
			</div>

			<form class="modal-body" on:submit|preventDefault={saveAccess}>
				<fieldset class="access-fieldset">
					<legend>Role</legend>
					{#each accessRoles as option}
						<label class="choice">
							<input type="radio" name="role" value={option} bind:group={accessRole} />
							<span>{ROLE_LABELS[option]}</span>
						</label>
					{/each}
					<p class="rule-note">
						You can grant roles below your own ({ROLE_LABELS[actorRank]}). The owner is set in
						configuration and cannot be changed here.
					</p>
				</fieldset>

				<fieldset class="access-fieldset">
					<legend>Areas this admin can open</legend>
					{#if permissionRule.ok}
						{#each PERMISSIONS as permission}
							<label class="choice">
								<input type="checkbox" value={permission} bind:group={accessPermissions} />
								<span>
									<strong>{PERMISSION_LABELS[permission].label}</strong>
									<span class="choice-detail">{PERMISSION_LABELS[permission].detail}</span>
								</span>
							</label>
						{/each}
					{:else}
						<p class="rule-note">{permissionRule.reason}</p>
					{/if}
				</fieldset>

				<div role="alert">
					{#if accessError}
						<div class="error-banner">{accessError}</div>
					{/if}
				</div>

				<div class="modal-footer">
					<button type="button" class="btn btn-secondary" on:click={closeAccess}>Cancel</button>
					<button type="submit" class="btn btn-primary" disabled={accessSaving}>
						{accessSaving ? 'Saving…' : 'Save access'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

{#if showInviteModal}
	<!-- svelte-ignore a11y-click-events-have-key-events -->
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div class="modal-overlay" on:click={closeInviteModal}>
		<!-- svelte-ignore a11y-click-events-have-key-events -->
		<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
		<div class="modal" on:click|stopPropagation role="dialog" aria-modal="true" tabindex="-1">
			<div class="modal-header">
				<h2>Invite GitHub User</h2>
				<button aria-label="Close" class="btn-close" on:click={closeInviteModal}>
					<svg
						fill="none"
						height="24"
						stroke="currentColor"
						stroke-width="2"
						viewBox="0 0 24 24"
						width="24"
					>
						<path d="M18 6L6 18M6 6l12 12" />
					</svg>
				</button>
			</div>

			<div class="modal-body">
				{#if selectedUser}
					<div class="selected-user">
						<img src={selectedUser.avatar_url} alt={selectedUser.login} class="avatar" />
						<div>
							<strong>@{selectedUser.login}</strong>
							<a
								href={selectedUser.html_url}
								target="_blank"
								rel="noopener noreferrer"
								class="github-link"
							>
								View on GitHub →
							</a>
						</div>
					</div>
				{/if}

				<div class="form-group">
					<label for="invite-email">Email Address</label>
					<input
						id="invite-email"
						type="email"
						bind:value={inviteEmail}
						placeholder="user@example.com"
						class:error={errors.email}
					/>
					{#if errors.email}
						<span class="error-message">{errors.email}</span>
					{/if}
				</div>

				{#if errors.general}
					<div class="error-banner">{errors.general}</div>
				{/if}
			</div>

			<div class="modal-footer">
				<button class="btn btn-secondary" on:click={closeInviteModal}>Cancel</button>
				<button class="btn btn-primary" on:click={inviteUser}>Send Invite</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.users-page {
		padding: var(--spacing-xl);
		max-width: var(--layout-page-max-width);
		margin: 0 auto;
	}

	.page-header {
		margin-bottom: var(--spacing-xl);
	}

	.page-header h1 {
		font-size: 2rem;
		font-weight: 600;
		color: var(--color-text);
		margin: 0 0 var(--spacing-sm) 0;
	}

	.page-description {
		color: var(--color-text-secondary);
		margin: 0;
	}

	.search-section {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--spacing-lg);
		margin-bottom: var(--spacing-xl);
	}

	.search-box label {
		display: block;
		font-weight: 500;
		margin-bottom: var(--spacing-sm);
		color: var(--color-text);
	}

	.search-input-wrapper {
		position: relative;
	}

	.search-icon {
		position: absolute;
		left: var(--spacing-md);
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-text-secondary);
	}

	.search-input {
		width: 100%;
		padding: var(--spacing-md) var(--spacing-md) var(--spacing-md) var(--spacing-2xl);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 1rem;
		background: var(--color-background);
		color: var(--color-text);
		transition: border-color var(--transition-fast);
	}

	.search-input:focus {
		outline: none;
		border-color: var(--color-primary);
	}

	.loading-indicator {
		position: absolute;
		right: var(--spacing-md);
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-text-secondary);
		font-size: 0.875rem;
	}

	.search-results {
		margin-top: var(--spacing-md);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		overflow: hidden;
		background: var(--color-background);
	}

	.search-result-item {
		width: 100%;
		display: flex;
		align-items: center;
		gap: var(--spacing-md);
		padding: var(--spacing-md);
		border: none;
		background: transparent;
		cursor: pointer;
		transition: background-color var(--transition-fast);
		text-align: left;
		border-bottom: 1px solid var(--color-border);
	}

	.search-result-item:last-child {
		border-bottom: none;
	}

	.search-result-item:hover:not(.disabled) {
		background: var(--color-surface);
	}

	.search-result-item.disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.avatar {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		object-fit: cover;
	}

	.user-info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}

	.username {
		font-weight: 500;
		color: var(--color-text);
	}

	.user-id {
		font-size: 0.875rem;
		color: var(--color-text-secondary);
	}

	.plus-icon {
		color: var(--color-primary);
	}

	.users-list {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--spacing-lg);
	}

	.users-list h2 {
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--color-text);
		margin: 0 0 var(--spacing-lg) 0;
	}

	.empty-state {
		text-align: center;
		padding: var(--spacing-2xl) var(--spacing-lg);
		color: var(--color-text-secondary);
	}

	.empty-state svg {
		margin: 0 auto var(--spacing-lg);
		opacity: 0.5;
	}

	.empty-state h3 {
		font-size: 1.125rem;
		font-weight: 500;
		color: var(--color-text);
		margin: 0 0 var(--spacing-sm) 0;
	}

	.empty-state p {
		margin: 0;
	}

	.users-table {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	thead {
		background: var(--color-background);
		border-bottom: 1px solid var(--color-border);
	}

	th {
		text-align: left;
		padding: var(--spacing-md);
		font-weight: 500;
		color: var(--color-text-secondary);
		font-size: 0.875rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}

	td {
		padding: var(--spacing-md);
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text);
	}

	tr:last-child td {
		border-bottom: none;
	}

	.user-cell {
		display: flex;
		align-items: center;
		gap: var(--spacing-md);
	}

	.avatar-placeholder {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--color-primary);
		color: var(--color-background);
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: 600;
	}

	.github-link {
		color: var(--color-primary);
		text-decoration: none;
		transition: opacity var(--transition-fast);
	}

	.github-link:hover {
		opacity: 0.8;
	}

	.pending-status {
		color: var(--color-text-secondary);
		font-style: italic;
	}

	.badge {
		display: inline-block;
		padding: var(--spacing-xs) var(--spacing-smd);
		border-radius: var(--radius-sm);
		font-size: 0.875rem;
		font-weight: 500;
	}

	.badge-admin {
		background: var(--color-primary);
		color: var(--color-background);
	}

	.badge-user {
		background: var(--color-surface);
		color: var(--color-text);
		border: 1px solid var(--color-border);
	}

	.actions {
		display: flex;
		gap: var(--spacing-sm);
	}

	.btn-icon {
		min-width: 44px;
		min-height: 44px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: var(--spacing-sm);
		border: none;
		background: transparent;
		cursor: pointer;
		color: var(--color-text);
		border-radius: var(--radius-sm);
		transition: background-color var(--transition-fast);
	}

	.btn-icon:hover {
		background: var(--color-background);
	}

	.perm-count {
		display: block;
		margin-top: var(--spacing-xs);
		font-size: 0.8rem;
		color: var(--color-text-secondary);
	}

	.access-fieldset {
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		padding: var(--spacing-md);
		margin: 0 0 var(--spacing-md) 0;
	}

	.access-fieldset legend {
		font-weight: 600;
		color: var(--color-text);
		padding: 0 var(--spacing-xs);
	}

	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--spacing-sm);
		min-height: 44px;
		padding: var(--spacing-xs) 0;
		cursor: pointer;
		color: var(--color-text);
	}

	.choice input {
		width: 24px;
		height: 24px;
		margin: 0;
		flex-shrink: 0;
		accent-color: var(--color-primary);
	}

	.choice-detail {
		display: block;
		font-size: 0.85rem;
		color: var(--color-text-secondary);
	}

	.rule-note {
		margin: var(--spacing-sm) 0 0 0;
		font-size: 0.9rem;
		color: var(--color-text-secondary);
	}

	.btn-danger {
		color: var(--color-danger);
	}

	.btn-danger:hover {
		background: color-mix(in srgb, var(--color-danger) 10%, transparent);
	}

	.btn-icon:disabled,
	.btn-icon.disabled {
		opacity: 0.4;
		cursor: not-allowed;
		pointer-events: none;
	}

	.modal-overlay {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.5);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 1000;
		padding: var(--spacing-lg);
	}

	.modal {
		background: var(--color-surface);
		border-radius: var(--radius-lg);
		width: 100%;
		max-width: 500px;
		box-shadow: var(--shadow-lg);
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: var(--spacing-lg);
		border-bottom: 1px solid var(--color-border);
	}

	.modal-header h2 {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 600;
		color: var(--color-text);
	}

	.btn-close {
		padding: var(--spacing-sm);
		border: none;
		background: transparent;
		cursor: pointer;
		color: var(--color-text-secondary);
		border-radius: var(--radius-sm);
		transition: background-color var(--transition-fast);
	}

	.btn-close:hover {
		background: var(--color-background);
	}

	.modal-body {
		padding: var(--spacing-lg);
	}

	.selected-user {
		display: flex;
		align-items: center;
		gap: var(--spacing-md);
		padding: var(--spacing-md);
		background: var(--color-background);
		border-radius: var(--radius-md);
		margin-bottom: var(--spacing-lg);
	}

	.selected-user div {
		display: flex;
		flex-direction: column;
		gap: var(--spacing-xs);
	}

	.form-group {
		margin-bottom: var(--spacing-lg);
	}

	.form-group label {
		display: block;
		font-weight: 500;
		margin-bottom: var(--spacing-sm);
		color: var(--color-text);
	}

	.form-group input {
		width: 100%;
		padding: var(--spacing-md);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 1rem;
		background: var(--color-background);
		color: var(--color-text);
		transition: border-color var(--transition-fast);
	}

	.form-group input:focus {
		outline: none;
		border-color: var(--color-primary);
	}

	.form-group input.error {
		border-color: var(--color-danger);
	}

	.error-message {
		display: block;
		margin-top: var(--spacing-xs);
		color: var(--color-danger);
		font-size: 0.875rem;
	}

	.error-banner {
		padding: var(--spacing-md);
		background: color-mix(in srgb, var(--color-danger) 10%, transparent);
		border: 1px solid var(--color-danger);
		border-radius: var(--radius-md);
		color: var(--color-danger);
		margin-bottom: var(--spacing-lg);
	}

	.modal-footer {
		display: flex;
		justify-content: flex-end;
		gap: var(--spacing-md);
		padding: var(--spacing-lg);
		border-top: 1px solid var(--color-border);
	}

	.btn {
		min-height: 44px;
		padding: var(--spacing-md) var(--spacing-lg);
		border: none;
		border-radius: var(--radius-md);
		font-size: 1rem;
		font-weight: 500;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.btn-secondary {
		background: var(--color-background);
		color: var(--color-text);
		border: 1px solid var(--color-border);
	}

	.btn-secondary:hover {
		background: var(--color-surface);
	}

	.btn-primary {
		background: var(--color-primary);
		color: var(--color-background);
	}

	.btn-primary:hover {
		opacity: 0.9;
	}

	@media (max-width: 768px) {
		.users-page {
			padding: 0;
			max-width: 100%;
		}

		.search-section,
		.users-list {
			padding: var(--spacing-md);
		}

		.loading-indicator {
			position: static;
			display: block;
			margin-top: var(--spacing-sm);
			padding-left: var(--spacing-2xl);
			transform: none;
		}

		.search-result-item,
		.selected-user {
			align-items: flex-start;
		}

		.selected-user {
			flex-direction: column;
		}

		.modal-overlay {
			align-items: flex-end;
			padding: var(--spacing-sm);
		}

		.modal {
			max-width: none;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		}

		.modal-footer {
			flex-direction: column-reverse;
			align-items: stretch;
		}

		.btn {
			width: 100%;
			justify-content: center;
		}
	}
</style>
