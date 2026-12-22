MobileNetV2 from the ONNX Model Zoo (https://github.com/onnx/models, Apache-2.0),
validated/vision/classification/mobilenet/model/mobilenetv2-12.onnx, cut after global average pooling
(output: 1,280 image features) with onnx.utils.extract_model. head.json: ridge regression from those features
to Pawpularity, trained by analysis/train_photo.py on the PetFinder.my Pawpularity starter data.
