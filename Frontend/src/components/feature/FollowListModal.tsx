import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, UserPlus, Users } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { usersApi } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

interface FollowUserRow {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string;
  city?: string;
  bio?: string;
  isFollowing?: boolean;
}

export interface FollowListModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userName?: string;
  mode: 'followers' | 'following';
  inApp?: boolean;
}

export const FollowListModal: React.FC<FollowListModalProps> = ({
  isOpen,
  onClose,
  userId,
  userName,
  mode,
  inApp = true,
}) => {
  const { user, isLoggedIn, refreshUser } = useAuth();
  const { error: toastError, success } = useToast();
  const [users, setUsers] = useState<FollowUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !userId) return;
    let active = true;
    setLoading(true);
    const loader =
      mode === 'followers' ? usersApi.getFollowers(userId) : usersApi.getFollowing(userId);
    loader
      .then((res) => {
        if (active && Array.isArray(res?.users)) {
          setUsers(res.users);
        }
      })
      .catch((err: any) => {
        if (active) {
          toastError(err?.message || `Could not load ${mode} list.`);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, userId, mode]);

  const handleToggleFollow = async (target: FollowUserRow) => {
    if (!isLoggedIn) {
      toastError('Please log in to follow travellers.');
      return;
    }
    if (!target.id || target.id === user?.id || busyId === target.id) return;

    const currentlyFollowing = Boolean(target.isFollowing);
    setBusyId(target.id);
    try {
      const res = currentlyFollowing
        ? await usersApi.unfollowUser(target.id)
        : await usersApi.followUser(target.id);

      setUsers((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, isFollowing: Boolean(res?.isFollowing ?? !currentlyFollowing) }
            : item
        )
      );
      void refreshUser();
      success(
        currentlyFollowing ? `Unfollowed ${target.name}` : `Following ${target.name}!`
      );
    } catch (err: any) {
      toastError(err?.message || 'Unable to update follow status.');
    } finally {
      setBusyId(null);
    }
  };

  const title =
    mode === 'followers'
      ? `${userName ? `${userName}'s ` : ''}Followers`
      : `${userName ? `${userName} is ` : ''}Following`;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="md">
      {loading ? (
        <div className="py-10 flex flex-col items-center justify-center gap-2 text-text-muted">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <span className="text-xs font-medium">Loading {mode}...</span>
        </div>
      ) : users.length === 0 ? (
        <div className="py-10 text-center space-y-2 text-text-muted">
          <Users className="w-8 h-8 mx-auto text-gray-300" />
          <p className="text-sm font-semibold text-text">
            {mode === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-gray-100 max-h-[60vh] overflow-y-auto">
          {users.map((row) => {
            const isSelf = Boolean(user?.id && row.id === user.id);
            const profilePath = isSelf
              ? '/app/profile'
              : `${inApp ? '/app' : ''}/users/${row.id}`;
            return (
              <div
                key={row.id}
                className="py-3 flex items-center justify-between gap-3"
              >
                <Link
                  to={profilePath}
                  onClick={onClose}
                  className="flex items-center gap-3 min-w-0 flex-1 hover:opacity-90"
                >
                  <Avatar src={row.avatarUrl || ''} name={row.name} size="md" className="shrink-0" />
                  <div className="min-w-0 text-left">
                    <p className="text-sm font-bold text-text truncate">{row.name}</p>
                    <p className="text-xs text-text-muted truncate">
                      @{row.username}
                      {row.city ? ` · ${row.city}` : ''}
                    </p>
                  </div>
                </Link>
                {!isSelf && isLoggedIn && (
                  <button
                    type="button"
                    disabled={busyId === row.id}
                    onClick={() => void handleToggleFollow(row)}
                    className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                      row.isFollowing
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-white text-primary border-primary hover:bg-emerald-50'
                    }`}
                  >
                    {busyId === row.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : row.isFollowing ? (
                      <>
                        <span>Following</span>
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3 h-3" />
                        <span>Follow</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
};
