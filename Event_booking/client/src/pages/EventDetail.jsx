import React, { useState, useEffect, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../utils/axios';
import { AuthContext } from '../context/AuthContext';
import { FaCalendarAlt, FaMapMarkerAlt, FaChair, FaMoneyBillWave, FaLock, FaCreditCard } from 'react-icons/fa';

const EventDetail = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useContext(AuthContext);
    const [event, setEvent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [bookingLoading, setBookingLoading] = useState(false);
    const [otp, setOtp] = useState('');
    const [showOTP, setShowOTP] = useState(false);
    const [error, setError] = useState('');
    const [successMsg, setSuccessMsg] = useState('');

    useEffect(() => {
        const fetchEvent = async () => {
            try {
                const { data } = await api.get(`/events/${id}`);
                setEvent(data);
            } catch (err) {
                setError('Failed to load event details.');
            } finally {
                setLoading(false);
            }
        };
        fetchEvent();
    }, [id]);

    // ─── Razorpay checkout launcher ───────────────────────────────────────────
    const launchRazorpay = (orderData) => {
        return new Promise((resolve, reject) => {
            const options = {
                key: orderData.keyId,
                amount: orderData.amount,
                currency: orderData.currency,
                name: 'Eventora',
                description: `Ticket: ${orderData.eventTitle}`,
                order_id: orderData.orderId,
                prefill: {
                    name: orderData.userName,
                    email: orderData.userEmail,
                },
                theme: { color: '#111827' },
                handler: (response) => resolve(response),
                modal: {
                    ondismiss: () => reject(new Error('Payment cancelled by user')),
                },
            };
            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (response) => reject(new Error(response.error.description)));
            rzp.open();
        });
    };

    // ─── Paid event booking (Razorpay) ────────────────────────────────────────
    const handlePaidBooking = async () => {
        if (!user) { navigate('/login'); return; }
        setBookingLoading(true);
        setError('');
        setSuccessMsg('');

        try {
            if (!showOTP) {
                // Step 1: send OTP
                await api.post('/bookings/send-otp');
                setShowOTP(true);
                setSuccessMsg('OTP sent to your email. Enter it below to proceed to payment.');
            } else {
                // Step 2: create Razorpay order (also verifies & consumes OTP)
                const { data: orderData } = await api.post('/payment/create-order', {
                    eventId: event._id,
                    otp,
                });

                setSuccessMsg('OTP verified! Opening payment gateway...');
                setShowOTP(false);
                setOtp('');

                // Step 3: open Razorpay popup
                let paymentResponse;
                try {
                    paymentResponse = await launchRazorpay(orderData);
                } catch (payErr) {
                    // User dismissed or payment failed
                    navigate('/payment-failed');
                    return;
                }

                // Step 4: verify payment on backend
                await api.post('/payment/verify', {
                    razorpay_order_id: paymentResponse.razorpay_order_id,
                    razorpay_payment_id: paymentResponse.razorpay_payment_id,
                    razorpay_signature: paymentResponse.razorpay_signature,
                    eventId: event._id,
                });

                navigate('/payment-success');
            }
        } catch (err) {
            setError(err.response?.data?.message || err.message || 'Booking failed');
            setShowOTP(false);
            setOtp('');
        } finally {
            setBookingLoading(false);
        }
    };

    // ─── Free event booking (existing manual flow) ────────────────────────────
    const handleFreeBooking = async () => {
        if (!user) { navigate('/login'); return; }
        setBookingLoading(true);
        setError('');
        setSuccessMsg('');

        try {
            if (!showOTP) {
                await api.post('/bookings/send-otp');
                setShowOTP(true);
                setSuccessMsg('OTP sent to your email. Please verify to confirm booking.');
            } else {
                await api.post('/bookings', { eventId: event._id, otp });
                setSuccessMsg('Booking requested! Awaiting admin confirmation.');
                setShowOTP(false);
                setOtp('');
                setEvent({ ...event, availableSeats: event.availableSeats - 1 });
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Booking failed');
        } finally {
            setBookingLoading(false);
        }
    };

    const handleBooking = () => {
        if (event.ticketPrice > 0) {
            handlePaidBooking();
        } else {
            handleFreeBooking();
        }
    };

    if (loading) return <div className="text-center py-20 text-xl font-semibold">Loading...</div>;
    if (error && !event) return <div className="text-center py-20 text-xl text-red-500">{error || 'Event not found'}</div>;

    const isSoldOut = event.availableSeats <= 0;
    const isPaid = event.ticketPrice > 0;
    const bookingDone = successMsg && !showOTP && !isPaid;

    return (
        <div className="max-w-4xl mx-auto bg-white rounded-2xl shadow-xl overflow-hidden mt-8">
            {event.image ? (
                <img src={event.image} alt={event.title} className="w-full h-80 object-cover" />
            ) : (
                <div className="w-full h-64 bg-gray-900 flex items-center justify-center text-white/50 text-6xl font-black uppercase tracking-widest">
                    {event.category}
                </div>
            )}

            <div className="p-8 md:p-12">
                <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-6">
                    <div>
                        <div className="inline-block bg-gray-200 text-gray-800 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wide mb-3">
                            {event.category}
                        </div>
                        <h1 className="text-4xl font-extrabold text-gray-900 mb-4">{event.title}</h1>
                        <p className="text-gray-600 text-lg leading-relaxed mb-6">{event.description}</p>
                    </div>

                    <div className="bg-gray-50 p-6 rounded-xl border border-gray-100 min-w-[300px] w-full md:w-auto shrink-0 shadow-sm">
                        <h3 className="text-xl font-bold text-gray-800 mb-6">Booking Details</h3>

                        <div className="space-y-4 mb-8">
                            <div className="flex items-center gap-4 text-gray-600">
                                <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-900 shrink-0">
                                    <FaMoneyBillWave />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-gray-400 uppercase">Ticket Price</p>
                                    <p className="font-bold text-gray-800 text-lg">
                                        {event.ticketPrice === 0
                                            ? <span className="text-green-500">Free</span>
                                            : <span>₹{event.ticketPrice}</span>}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-4 text-gray-600">
                                <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-900 shrink-0">
                                    <FaChair />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-gray-400 uppercase">Availability</p>
                                    <p className="font-bold text-gray-800">
                                        <span className={event.availableSeats < 10 ? 'text-orange-500' : ''}>
                                            {event.availableSeats}
                                        </span> / {event.totalSeats}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-4 text-gray-600">
                                <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-900 shrink-0">
                                    <FaCalendarAlt />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-gray-400 uppercase">Date</p>
                                    <p className="font-bold text-gray-800">{new Date(event.date).toLocaleDateString()}</p>
                                </div>
                            </div>

                            <div className="flex items-center gap-4 text-gray-600">
                                <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center text-gray-900 shrink-0">
                                    <FaMapMarkerAlt />
                                </div>
                                <div>
                                    <p className="text-sm font-semibold text-gray-400 uppercase">Location</p>
                                    <p className="font-bold text-gray-800">{event.location}</p>
                                </div>
                            </div>
                        </div>



                        {showOTP && (
                            <div className="mb-4">
                                <label className="block text-sm font-semibold text-gray-700 mb-2">
                                    <FaLock className="inline mr-1 text-gray-500" />
                                    Enter OTP to {isPaid ? 'Proceed to Payment' : 'Confirm'}
                                </label>
                                <input
                                    type="text"
                                    required
                                    placeholder="6-digit code"
                                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-gray-700 transition shadow-sm font-bold tracking-widest text-center text-lg"
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value)}
                                    maxLength="6"
                                />
                            </div>
                        )}

                        <button
                            onClick={handleBooking}
                            disabled={isSoldOut || bookingLoading || (showOTP && !otp) || bookingDone}
                            className={`w-full py-4 px-6 rounded-xl font-bold text-lg transition shadow-lg flex items-center justify-center gap-2 ${
                                isSoldOut || bookingDone
                                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                                    : bookingLoading
                                    ? 'bg-gray-700 text-white cursor-not-allowed'
                                    : isPaid
                                    ? 'bg-blue-600 hover:bg-blue-700 text-white hover:shadow-xl hover:-translate-y-1'
                                    : 'bg-gray-900 hover:bg-black text-white hover:shadow-xl hover:-translate-y-1'
                            }`}
                        >
                            {bookingLoading
                                ? 'Processing...'
                                : bookingDone
                                ? '✓ Request Sent'
                                : isSoldOut
                                ? 'Sold Out'
                                : showOTP
                                ? (isPaid ? '🔒 Verify & Pay' : 'Verify OTP & Confirm')
                                : (isPaid ? '💳 Buy Ticket — ₹' + event.ticketPrice : 'Confirm Registration')}
                        </button>

                        {error && <p className="text-red-500 mt-4 text-center font-medium bg-red-50 p-2 rounded">{error}</p>}
                        {successMsg && <p className="text-green-600 mt-4 text-center font-medium bg-green-50 p-2 rounded">{successMsg}</p>}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default EventDetail;
