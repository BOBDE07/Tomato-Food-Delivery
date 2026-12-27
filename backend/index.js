import 'dotenv/config'
import express from 'express' ; 
import connectDB from './src/config/db.js';
import cookieParser from 'cookie-parser';
import http from 'http';
import authRouter from './src/routes/auth.route.js';
import userRouter from './src/routes/user.route.js';
import restaurantRouter from './src/routes/restaurant.route.js';
import foodItemRouter from './src/routes/foodItems.route.js';
import orderRouter from './src/routes/order.route.js';
import deliveryBoyRouter from './src/routes/deliveryBoy.route.js';
import { initSocket } from "./src/config/socket.js";

connectDB() 
const app = express() ;
const PORT = process.env.PORT || 4000 ; 

const httpServer = http.createServer(app);

initSocket(httpServer);

httpServer.listen(PORT, () => {
    console.log(`Server + Socket.io running on port ${PORT}`);
});


// middleware 
app.use(cookieParser() ) ;
app.use(express.json() ) ; 


app.use('/api/auth' , authRouter) ; 
app.use("/api/user", userRouter) ; 
app.use('/api/restaurant' , restaurantRouter) ;
app.use('/api/foodItem' , foodItemRouter) ;
app.use('/api/order' , orderRouter) ;
app.use('/api/deliveryBoy' , deliveryBoyRouter )

app.get('/', (req, res) => {
    res.send('Backend is Running.')
}) ; 

// app.listen(PORT , () =>{
//     connectDB()
//     console.log(`Server is ruuning on port: ${PORT}`);
    
// }) ;