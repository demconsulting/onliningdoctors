export const doctorAccountUpdate = (action: string, reason?: string) => {
  const restore = action === "unsuspend" || action === "reactivate";
  return {
    is_suspended: !restore,
    suspension_reason: restore ? null : reason,
    ...(action === "unsuspend" ? { is_available: true } : !restore ? { is_available: false } : {}),
  };
};

export const reinstatementNotification = (targetUserId: string, isDoctor: boolean) => ({
  user_id: targetUserId,
  title: "Account Reinstated",
  message: isDoctor
    ? "Your account has been reinstated. You are now visible to patients again."
    : "Your account has been reinstated. You can now use your account again.",
  type: "moderation",
  link: isDoctor ? "/doctor" : "/dashboard",
});
