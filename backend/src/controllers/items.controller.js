import { FoodItem } from "../models/foodItems.model.js";
import { Restaurant } from "../models/restaurant.model.js";
import uploadOnCloudinary from "../utils/cloudinary.util.js";

const addItem = async (req , res ) =>{
    try {
        const { foodname , category, foodType, foodPrice } = req.body ;
        let image; 
        if(req.file) {
            image = await uploadOnCloudinary(req.file.path) ; 
        }

        const restaurant = await Restaurant.findOne({ owner : req.userId}) ; 
        if(!restaurant) {
            return res.status(400).json({
                success:false , 
                message: 'Restaurant not Found in DB.'
            })
        }

        const item = await FoodItem.create({
            foodname, 
            category, 
            foodType ,
            foodPrice , 
            image , 
            restaurant : restaurant._id 
        })

        if(!item) {
            return res.status(400).json({
                success: false , 
                message: 'error while Adding item in DB.' , 
                
            })
        }

        return res.status(201).json({
            success: true, 
            message: 'Food Item added successfully.'
        })

    } catch (error) {
        console.log('Error while Adding the item: ', error);
        return res.status(500).json({
            success: false, 
            message: 'Error while Adding the item'
        })
    }
}

const editFoodItem = async ( req , res ) => {
    try {
        const itemId = req.params.itemId ; 
        if(!itemId ) {
            return res.status(400).json({
                success: false , 
                message: 'Item Id not found'
            })
        }
        const { foodname , category, foodType, foodPrice } = req.body ;
        let image ; 
        if(req.file) {
            image = await uploadOnCloudinary(req.file.path) 
        }

        const item = await FoodItem.findByIdAndUpdate(itemId , {
            foodname , 
            category, 
            foodType, 
            foodPrice , 
            image 
        } , { new : true })

        if(!item ) {
            return res.status(400).json({
                success: false , 
                message: 'Food Item not found.'
            })
        }

        return res.status(200).jsonn({
            success: true , 
            message: 'Food item Edit successfully.'
        })

    } catch (error) {
        console.log('Error while editing food item: ' , error);
        return res.status(500).jsonn({
            success: false , 
            message: 'Error while editing food item'
        })
        
    }
}

const deleteFoodItem = async(req, res ) =>{

}


export {
    addItem ,
    editFoodItem, 
    deleteFoodItem
}

