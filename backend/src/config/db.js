import mongoose from "mongoose";

const connectDB = async () =>{
    try {
        const db = await mongoose.connect(process.env.MONGODB_URI) ; 
        // console.log(db) ; 
        console.log('DataBase connected successfully...')
    } catch (error) {
        console.log('DataBase connection failed: ', error) ; 
        process.exit(1) ;

    }
}

export default connectDB ; 