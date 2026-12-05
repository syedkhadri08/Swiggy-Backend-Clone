// Order lifecycle: states, allowed transitions and who may trigger them.

const STATUS = {
  UNDER_REVIEW: "Under Review", // held by the fraud module until an admin decides
  PLACED: "Order Placed",
  ACCEPTED: "Restaurant Accepted",
  PREPARING: "Preparing Food",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  REJECTED: "Rejected", // rejected by fraud review
};

const TERMINAL = [STATUS.DELIVERED, STATUS.CANCELLED, STATUS.REJECTED];
const ACTIVE = [STATUS.PLACED, STATUS.ACCEPTED, STATUS.PREPARING, STATUS.OUT_FOR_DELIVERY];

const TRANSITIONS = {
  [STATUS.PLACED]: [STATUS.ACCEPTED, STATUS.CANCELLED],
  [STATUS.ACCEPTED]: [STATUS.PREPARING, STATUS.CANCELLED],
  [STATUS.PREPARING]: [STATUS.OUT_FOR_DELIVERY, STATUS.CANCELLED],
  [STATUS.OUT_FOR_DELIVERY]: [STATUS.DELIVERED],
  [STATUS.DELIVERED]: [],
  [STATUS.CANCELLED]: [],
  [STATUS.REJECTED]: [],
  // Under Review is only resolved through the admin fraud endpoints.
  [STATUS.UNDER_REVIEW]: [],
};

// Statuses each role may set through PUT /api/orders/update-status/:orderId.
const ROLE_ALLOWED = {
  restaurant: [STATUS.ACCEPTED, STATUS.PREPARING, STATUS.CANCELLED],
  delivery: [STATUS.OUT_FOR_DELIVERY, STATUS.DELIVERED],
  admin: [STATUS.ACCEPTED, STATUS.PREPARING, STATUS.OUT_FOR_DELIVERY, STATUS.DELIVERED, STATUS.CANCELLED],
};

// A customer may cancel until the kitchen starts preparing.
const USER_CANCELLABLE = [STATUS.UNDER_REVIEW, STATUS.PLACED, STATUS.ACCEPTED];

const canTransition = (from, to) => (TRANSITIONS[from] || []).includes(to);

module.exports = { STATUS, TERMINAL, ACTIVE, TRANSITIONS, ROLE_ALLOWED, USER_CANCELLABLE, canTransition };
