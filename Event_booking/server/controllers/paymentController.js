const Razorpay = require('razorpay');
const crypto = require('crypto');
const Booking = require('../models/Booking');
const Event = require('../models/Event');
const OTP = require('../models/OTP');
const { sendBookingEmail } = require('../utils/email');

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// POST /api/payment/create-order
// Creates a Razorpay order after verifying OTP
exports.createOrder = async (req, res) => {
    try {
        const { eventId, otp } = req.body;

        // 1. Verify OTP
        const validOTP = await OTP.findOne({ email: req.user.email, otp, action: 'event_booking' });
        if (!validOTP) {
            return res.status(400).json({ message: 'Invalid or expired OTP' });
        }

        // 2. Validate event
        const event = await Event.findById(eventId);
        if (!event) return res.status(404).json({ message: 'Event not found' });
        if (event.availableSeats <= 0) return res.status(400).json({ message: 'No seats available' });
        if (event.ticketPrice === 0) return res.status(400).json({ message: 'Use standard booking for free events' });

        // 3. Check for duplicate booking
        const existingBooking = await Booking.findOne({ userId: req.user.id, eventId });
        if (existingBooking && existingBooking.status !== 'cancelled') {
            return res.status(400).json({ message: 'Already booked or pending for this event' });
        }

        // 4. Create Razorpay order (amount in paise)
        const order = await razorpay.orders.create({
            amount: event.ticketPrice * 100,
            currency: 'INR',
            receipt: `rcpt_${req.user.id.slice(-8)}_${eventId.toString().slice(-8)}`,
            notes: {
                eventId: eventId.toString(),
                userId: req.user.id.toString(),
                eventTitle: event.title,
            },
        });

        // 5. Consume OTP
        await OTP.deleteOne({ _id: validOTP._id });

        res.json({
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
            keyId: process.env.RAZORPAY_KEY_ID,
            eventTitle: event.title,
            userName: req.user.name,
            userEmail: req.user.email,
        });
    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({ message: 'Failed to create payment order', error: error.message });
    }
};

// POST /api/payment/verify
// Verifies Razorpay signature and confirms booking
exports.verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, eventId } = req.body;

        // 1. Verify HMAC-SHA256 signature
        const body = razorpay_order_id + '|' + razorpay_payment_id;
        const expectedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(body)
            .digest('hex');

        if (expectedSignature !== razorpay_signature) {
            return res.status(400).json({ success: false, message: 'Payment verification failed — invalid signature' });
        }

        // 2. Load event and reduce seat count
        const event = await Event.findById(eventId);
        if (!event) return res.status(404).json({ success: false, message: 'Event not found' });
        if (event.availableSeats <= 0) {
            return res.status(400).json({ success: false, message: 'No seats available' });
        }

        // 3. Create confirmed booking
        const booking = await Booking.create({
            userId: req.user.id,
            eventId,
            status: 'confirmed',
            paymentStatus: 'paid',
            paymentMethod: 'razorpay',
            razorpayOrderId: razorpay_order_id,
            razorpayPaymentId: razorpay_payment_id,
            amount: event.ticketPrice,
        });

        // 4. Decrement available seats
        event.availableSeats -= 1;
        await event.save();

        // 5. Send confirmation email
        await sendBookingEmail(req.user.email, req.user.name, event.title);

        res.json({ success: true, message: 'Payment verified and booking confirmed!', booking });
    } catch (error) {
        console.error('Verify payment error:', error);
        res.status(500).json({ success: false, message: 'Server error during payment verification', error: error.message });
    }
};
