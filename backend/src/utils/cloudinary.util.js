import { v2 as cloudinary } from 'cloudinary'
import fs from 'fs' 

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME ,
    api_key : process.env.CLOUDINARY_API_KEY ,
    api_secret: process.env.CLOUDINARY_API_SECRET 
}) ; 

const uploadOnCloudinary = async ( file ) =>{
    try {
        const result = await cloudinary.uploader.upload(file) ;
        fs.unlinkSync(file) ; 
        return result.secure_url ;
    } catch (error) {
        fs.unlinkSync(file) ;
        console.log('Error while uploading image on cloudinary.',error) ;
    }
}

export default uploadOnCloudinary ;

