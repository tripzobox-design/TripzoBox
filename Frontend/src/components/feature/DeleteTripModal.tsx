import React, { useState } from 'react';
import { Trash2, Loader2 } from 'lucide-react';
import { Trip } from '../../types';
import { useTrips } from '../../context/TripsContext';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

export interface DeleteTripModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: Trip | null;
  onDeleted?: (trip: Trip) => void;
}

export const DeleteTripModal: React.FC<DeleteTripModalProps> = ({
  isOpen,
  onClose,
  trip,
  onDeleted,
}) => {
  const { deleteTrip, refreshTrips } = useTrips();
  const { success, error: toastError } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);

  if (!trip) return null;

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      await deleteTrip(trip.id);
      await refreshTrips().catch(() => {});
      success(`Trip "${trip.name}" was permanently deleted.`, 'Trip Removed');
      onClose();
      onDeleted?.(trip);
    } catch (err: any) {
      toastError(err?.message || 'Failed to delete trip. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isDeleting) onClose();
      }}
      title="Delete Trip"
      maxWidth="sm"
    >
      <div className="space-y-4 text-center">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-2 border border-red-100">
          <Trash2 className="w-6 h-6 stroke-[2.2]" />
        </div>
        <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">
          Are you sure you want to delete{' '}
          <strong className="text-gray-900 font-bold">"{trip.name}"</strong>?
        </p>
        <p className="text-[11px] text-red-700 bg-red-50 p-2.5 rounded-xl border border-red-200">
          This will permanently remove the trip room, all join requests, and room chat history.
          Joined members will be notified. This action cannot be undone.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <Button
            type="button"
            variant="secondary"
            className="w-1/2 border border-gray-200"
            disabled={isDeleting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="w-1/2 !bg-red-600 hover:!bg-red-700 !text-white font-bold border-transparent"
            disabled={isDeleting}
            onClick={handleConfirmDelete}
          >
            {isDeleting ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Deleting...
              </span>
            ) : (
              'Yes, Delete'
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
